import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Blueprint, ClosedGroups, CockpitSection, Info, Monitor, OpenSections, Package, Tokens, Tree, TreeEntry, Viewer, Workspace } from '../types'
import { readData, type ReadText } from './data'
import { closing, projectOf, readLevel, VIEW_BYTES, viewText, type KindOf } from './tree'
import { findHubs, findWorkspaces, infoLines, pickedPath, type RunAibos } from './workspaces'

// AIBOS Cockpit (mod-aibos-cockpit 0.2.0), Spezifikation: MMC-Cockpit, @Spec/02 mit @Spec/01.
// Blaupause in $.state, Sammeln, Leiste, Baum. Gesammelt wird nie im Zeichnen und nie im Session-Start
// selbst, sondern danach über $.clock.after (Spec 01 und 02, Sammeln und Blaupause).

const EMPTY: Blueprint = { hubs: [], workspaces: [], isSearched: false, isCollecting: false }

// Tag ändern, wenn sich die Felder der Blaupause ändern: ein alter Wert wird dann verworfen.
export const blueprint = atom({ plugin: 'aibos-cockpit', key: 'blueprint' } as const, EMPTY, {
  shape: 'blueprint-2',
})

// Beim Start ist nur der Abschnitt Projekt aufgeklappt, mit der ersten Ebene des Projekts (Spec 02, Leiste; Memo 60).
const OPEN_AT_START: OpenSections = {
  toolkit: false,
  einstellungen: false,
  hubs: false,
  monitor: false,
  kommando: false,
  workspaces: false,
  projekt: true,
}
// Tag geändert: ein gespeicherter Stand mit anderem Startzustand gilt nicht mehr.
export const sections = atom({ plugin: 'aibos-cockpit', key: 'sections' } as const, OPEN_AT_START, {
  shape: 'sections-6',
})

// Baum der Workspaces: aufgeklappte Ordner und ihre zuletzt gelesenen Ebenen (Spec 01, Baum).
const NO_TREE: Tree = { open: {}, levels: {} }
export const tree = atom({ plugin: 'aibos-cockpit', key: 'tree' } as const, NO_TREE, { shape: 'tree-1' })

// Karte Info eines Workspace (Spec 02, Menüs der Workspaces; Memo 54, F88).
const NO_INFO: Info = { lines: [] }
export const info = atom({ plugin: 'aibos-cockpit', key: 'info' } as const, NO_INFO, { shape: 'info-1' })

// Menü an der Titelzeile Workspaces; ein Pfad beginnt immer mit `/`, der Schlüssel kann keiner sein.
const ADD_MENU = '#workspaces'
// Dialoge von macOS für die Workspace-Liste; die Bestätigung im Dialog ist das Ja (Memo 61).
const OSASCRIPT = '/usr/bin/osascript'
// Ein Dialog wartet auf den User: höchstens zehn Minuten.
const DIALOG_TIMEOUT_MS = 600_000
const ADD_SCRIPT = 'POSIX path of (choose folder with prompt "Workspace hinzufügen")'
const REMOVE_BUTTON = 'Aus der Liste nehmen'
// Der Pfad kommt als Argument, nicht im Skript: kein Quoting.
const REMOVE_SCRIPT = [
  'on run argv',
  `button returned of (display dialog "Workspace aus der Liste nehmen?" & return & return & item 1 of argv buttons {"Abbrechen", "${REMOVE_BUTTON}"} default button 2 cancel button 1)`,
  'end run',
]
// Ein Bash-Aufruf, der die Workspace-Liste ändert: am Ende des Zuges sammelt die Mod wie mit ↻.
const CHANGES_LIST = /\baibos\b.*\s--workspaces\s+(add|remove|--scan|--prune)\b/
let searchAtTurnEnd = false

// Symbole im Baum: Projektordner (mit `@/`), Paket-Repo (Ordner direkt in `@Package`), Schublade (Name mit `@`),
// anderer Ordner; Dateien ohne.
// Ein Git-Repo trägt sein Symbol rechts am Namen.
const ICON_PROJECT = '🗂️'
const ICON_PACKAGE = '🎁'
const ICON_DRAWER = '🗄️'
const ICON_FOLDER = '📁'
const ICON_GIT = '⚜️'
// Pfeile zum Klappen im Baum: mittlere Dreiecke, als Text (U+FE0E), damit macOS kein Emoji zeichnet.
const TREE_CLOSED = '⏵\uFE0E '
const TREE_OPEN = '⏷\uFE0E '
// Ein Workspace trägt dasselbe Symbol wie der Abschnitt Workspaces.
const ICON_WORKSPACE = '🏵️'
// Zeichen der Art rechts am Namen eines Workspace (Spec 02, Leiste; Memo 39).
const KIND_SIGNS: { [kind: string]: string } = { cloud: '☁️', lokal: '💻', aibos: '⚜️', netz: '📡' }
// Hinweis je Stand außer ok; ein fehlender Workspace lässt sich nicht aufklappen (F73).
const STATE_HINTS: { [state: string]: string } = { missing: 'fehlt', unbound: 'nicht gebunden' }
const ICON_HOME = '🏠'

// Ansicht einer Datei aus dem Baum, nur lesend, in einem eigenen Pane.
const NO_VIEW: Viewer = { isCut: false, isReading: false }
export const viewer = atom({ plugin: 'aibos-cockpit', key: 'viewer' } as const, NO_VIEW, { shape: 'viewer-1' })
export const VIEW_PANE = 'aibos-cockpit-file'

// Gruppen des Toolkits: zugeklappte merkt sich die Session; neue Gruppen sind aufgeklappt.
const NO_GROUPS: ClosedGroups = {}
export const groups = atom({ plugin: 'aibos-cockpit', key: 'groups' } as const, NO_GROUPS, { shape: 'groups-1' })

// Abschnitt Monitor: Tokens je Zug und Summe, Kosten und Kontext der Session (Memo 26).
const NO_TOKENS: Tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
const NO_MONITOR: Monitor = { total: NO_TOKENS, turns: 0 }
export const monitor = atom({ plugin: 'aibos-cockpit', key: 'monitor' } as const, NO_MONITOR, { shape: 'monitor-1' })

function addTokens(a: Tokens, b: Tokens): Tokens {
  return { input: a.input + b.input, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, output: a.output + b.output }
}

/** Alle Input-Tokens eines Zuges: ohne Cache, gelesen und geschrieben. */
function inputOf(t: Tokens): number {
  return t.input + t.cacheRead + t.cacheWrite
}

/** Ganze Zahl mit Punkt als Tausendertrenner: 12.345. */
export function grouped(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Dollar mit zwei Stellen, unter einem Cent mit vier: $0.0042. */
export function dollars(usd: number): string {
  return `$${usd.toFixed(usd > 0 && usd < 0.01 ? 4 : 2)}`
}

/** Klappt eine Gruppe des Toolkits auf oder zu. */
async function toggleGroup($: any, title: string): Promise<void> {
  await closeMenu($)
  await update($, groups, g => ({ ...g, [title]: !g[title] }))
}

export const PANE = 'aibos-cockpit'
const TITLE = 'AIBOS Cockpit'
const ORDER: { id: CockpitSection; title: string; icon: string }[] = [
  { id: 'toolkit', title: 'Toolkit', icon: '🧩' },
  { id: 'einstellungen', title: 'Einstellungen', icon: '⚙️' },
  { id: 'hubs', title: 'Hubs', icon: '🌐' },
  { id: 'monitor', title: 'Monitor', icon: '📊' },
  { id: 'kommando', title: 'Kommando', icon: '▶️' },
  { id: 'workspaces', title: 'Workspaces', icon: '🏵️' },
  { id: 'projekt', title: 'Projekt', icon: '🗂️' },
]

// Graue Fläche der Titelzeilen, halbtransparent, damit sie im hellen und im dunklen Modus passt.
const HEADER_BG = 'rgba(128, 128, 128, 0.15)'
const HEADER_BG_HOVER = 'rgba(128, 128, 128, 0.25)'
// Schwebendes Menü: deckend, damit die Zeilen darunter nicht durchscheinen.
const MENU_BG = 'rgb(44, 44, 46)'
const MENU_BORDER = 'rgba(128, 128, 128, 0.5)'

const MISSING = / failed: ENOENT$/
const AIBOS_TIMEOUT_MS = 30000

// Ein Sammeln nach dem anderen; ein neuer Auftrag wartet, bis das laufende fertig ist.
let queue: Promise<void> = Promise.resolve()

/**
 * Sammelt Toolkit, Einstellungen und Projekt; mit `search` (Start und ↻) dazu Workspaces und Hubs
 * aus `aibos … --json`. Am Ende eines Zuges ruft die Mod `aibos` nicht auf (Spec 02, Sammeln und Blaupause).
 * Wirft nie.
 */
async function collect($: any, search: boolean): Promise<void> {
  await update($, blueprint, b => ({ ...b, isCollecting: true }))
  let next: Partial<Blueprint> = {}
  try {
    const cwd: string = await $.session.cwd()
    const home: string = (await $.env.get('HOME')) ?? ''
    const readText: ReadText = async path => {
      try {
        return await $.fs.read(path)
      } catch (err) {
        if (err instanceof Error && MISSING.test(err.message)) return null
        throw err
      }
    }
    next.data = await readData(cwd, home, readText)
    next.project = await projectOf(cwd, async p => {
      try {
        return (await $.fs.stat(p)).kind
      } catch {
        return null
      }
    })
    if (search) {
      // Im Arbeitsverzeichnis der Session, damit die Hub-Liste ihres Projekts gilt (Memo 39, H8).
      const run: RunAibos = args =>
        $.process.run([`${home}/.aibos/bin/aibos`, ...args], { cwd, timeoutMs: AIBOS_TIMEOUT_MS })
      const [found, hubs] = await Promise.all([findWorkspaces(run), findHubs(run)])
      next = {
        ...next,
        workspaces: found.workspaces,
        workspacesError: found.error,
        hubs: hubs.hubs,
        hubsError: hubs.error,
        isSearched: true,
      }
    }
  } catch (err) {
    // Nur ein Fehler außerhalb der Lesefunktionen kommt hierher; die alte Blaupause bleibt.
    next = {}
    await $.ui.status(`AIBOS Cockpit: Sammeln gescheitert (${err instanceof Error ? err.message : String(err)})`)
  }
  // Das Projekt der Session ist beim ersten Fund aufgeklappt; danach gilt, was der User klappt.
  const before = await read($, blueprint)
  const project = next.project
  if (project && before.project !== project) await update($, tree, t => ({ ...t, open: { ...t.open, [project]: true } }))
  // Die aufgeklappten Ebenen des Baums neu lesen (Spec 01, Sammeln und Blaupause).
  const t = await read($, tree)
  // Nichts unter einem fehlenden Workspace (F73, B80).
  const missing = (next.workspaces ?? before.workspaces).filter(w => w.state === 'missing').map(w => w.root)
  const isUnderMissing = (path: string) => missing.some(root => path === root || path.startsWith(`${root}/`))
  await Promise.all(Object.keys(t.open).filter(path => !isUnderMissing(path)).map(path => loadLevel($, path)))
  const collectedAt: number = await $.clock.now()
  await update($, blueprint, b => ({ ...b, ...next, isCollecting: false, collectedAt }))
}

/** Liest eine Ebene des Baums in die Blaupause. Wirft nie. */
async function loadLevel($: any, path: string): Promise<void> {
  const kindOf: KindOf = async p => {
    try {
      return (await $.fs.stat(p)).kind
    } catch {
      return null
    }
  }
  const level = await readLevel(path, p => $.fs.list(p), kindOf)
  await update($, tree, t => ({ ...t, levels: { ...t.levels, [path]: level } }))
}

/** Schließt ein offenes Menü: jeder andere Klick im Cockpit tut das. */
async function closeMenu($: any): Promise<void> {
  const t = await read($, tree)
  if (t.menu !== undefined) await update($, tree, x => ({ ...x, menu: undefined }))
  const i = await read($, info)
  if (i.id !== undefined) await update($, info, () => NO_INFO)
}

/** Öffnet oder schließt das Menü eines Ordners; eine Karte Info schließt dabei. */
async function toggleMenu($: any, path: string): Promise<void> {
  const i = await read($, info)
  if (i.id !== undefined) await update($, info, () => NO_INFO)
  await update($, tree, t => ({ ...t, menu: t.menu === path ? undefined : path }))
}

/** ⋯ an der Titelzeile Workspaces: klappt den Abschnitt auf und öffnet das Menü „Workspace hinzufügen“. */
async function toggleAddMenu($: any): Promise<void> {
  const open = await read($, sections)
  if (!open.workspaces) await update($, sections, o => ({ ...o, workspaces: true }))
  await toggleMenu($, ADD_MENU)
}

/** Ruft `aibos --workspaces <args> --yes` auf, meldet Fehler als Toast und sammelt neu wie mit ↻. */
async function changeList($: any, args: string[]): Promise<void> {
  const home: string = (await $.env.get('HOME')) ?? ''
  try {
    const r = await $.process.run([`${home}/.aibos/bin/aibos`, '--workspaces', ...args, '--yes'], { timeoutMs: AIBOS_TIMEOUT_MS })
    if (r.exitCode !== 0) $.ui.toast(`aibos --workspaces ${args[0]}: ${(r.stderr || r.stdout).trim() || `Exit ${r.exitCode}`}`)
  } catch (err) {
    $.ui.toast(`aibos --workspaces ${args[0]}: ${err instanceof Error ? err.message : String(err)}`)
  }
  await refresh($)
}

/** „Workspace hinzufügen“: Ordnerdialog von macOS; nach der Auswahl nimmt aibos den Ordner auf (Memo 61). */
async function addWorkspace($: any): Promise<void> {
  await closeMenu($)
  let r: { exitCode: number; stdout: string }
  try {
    r = await $.process.run([OSASCRIPT, '-e', ADD_SCRIPT], { timeoutMs: DIALOG_TIMEOUT_MS })
  } catch {
    return
  }
  // Abbrechen gibt einen Exit-Code ungleich 0.
  const path = r.exitCode === 0 ? pickedPath(r.stdout) : ''
  if (path) await changeList($, ['add', path])
}

/** „Aus der Liste nehmen“: Ja/Nein-Dialog von macOS mit dem Pfad; bei Ja nimmt aibos ihn heraus (Memo 61). */
async function removeWorkspace($: any, root: string): Promise<void> {
  await closeMenu($)
  let r: { exitCode: number; stdout: string }
  try {
    r = await $.process.run([OSASCRIPT, ...REMOVE_SCRIPT.flatMap(line => ['-e', line]), root], { timeoutMs: DIALOG_TIMEOUT_MS })
  } catch {
    return
  }
  if (r.exitCode === 0 && r.stdout.trim() === REMOVE_BUTTON) await changeList($, ['remove', root])
}

/** „Info“: Karte mit Pfad, Art, Version; das Remote liest die Mod hier aus `.git/config`, nie beim Zeichnen (F88, F89). */
async function showInfo($: any, root: string): Promise<void> {
  await closeMenu($)
  const w = (await read($, blueprint)).workspaces.find(x => x.root === root)
  if (!w) return
  const home: string = (await $.env.get('HOME')) ?? ''
  const hint = STATE_HINTS[w.state]
  await update($, info, () => ({ id: root, lines: infoLines(w, home, null, hint) }))
  if (w.state === 'missing') return
  let config: string
  try {
    config = await $.fs.read(`${root}/.git/config`)
  } catch {
    return
  }
  const lines = infoLines(w, home, config, hint)
  await update($, info, i => (i.id === root ? { id: root, lines } : i))
}

/** Menüpunkt „Session starten“: schreibt den Auftrag ins Eingabefeld; abgeschickt wird von Hand. */
async function startSession($: any, path: string): Promise<void> {
  await update($, tree, t => ({ ...t, menu: undefined }))
  await $.prompt.fill({ text: `Starte eine Session in ${path}` })
}

/** Eintrag „Seiten-Chat“: trägt `/btw ` ins Eingabefeld ein, abgeschickt wird von Hand (Spec 02, Kommando; Memo 50). */
async function sideChat($: any): Promise<void> {
  await closeMenu($)
  await $.prompt.fill({ text: '/btw ' })
}

/**
 * Zählt die Zeilen des Baums beim Zeichnen; merkt sich die Zeile mit offenem Menü. `before` sind die
 * Zeilen des Panes über dem Baum, `offset` und `rows` das sichtbare Fenster (geschätzt, in Zeilen).
 */
type Lines = {
  n: number
  menuAt?: number
  before: number
  offset: number
  rows: number
  columns: number
  site: string
  /** Karte Info, die offen ist; sie steht an der Stelle des Menüs. */
  info?: Info
  /** Die Workspaces, deren Wurzeln das Menü der Workspaces tragen (nur im Abschnitt Workspaces). */
  roots?: Workspace[]
}

/** Schlüssel eines Ordners im Baum eines Abschnitts: derselbe Ordner kann in Workspaces und Projekt stehen. */
function siteKey(site: string, path: string): string {
  return site ? `${site}:${path}` : path
}

/** Höhe der Menükarte: Rahmen, ein Eintrag, Rahmen. */
const MENU_ROWS = 3
const TIP_ROWS = 3
// Einträge einer Gruppe stehen unter dem Namen der Gruppe, nach Pfeil und Symbol.
const ITEM_INDENT = 5

/** Zeile eines Ordners: Klick klappt, beim Hovern erscheint ⋯ am rechten Rand. */
function folderRow($: any, el: any, path: string, label: any, t: Tree, ln: Lines, tip?: string): any {
  const { Box, Button } = el
  const isOpen = !!t.open[path]
  const id = siteKey(ln.site, path)
  const line = ln.before + ln.n
  markMenu(id, t, ln)
  ln.n++
  return (
    <Box key={scopeOf('row', id)} flexDirection="row" width="100%">
      <Button key={`dir:${id}`} plain onPress={() => toggleFolder($, path)}>
        {isOpen ? TREE_OPEN : TREE_CLOSED}
        {label}
      </Button>
      {menuDots($, el, id, t)}
      {tip ? tipCard(el, tip, line, ln.offset) : ''}
    </Box>
  )
}

/** Merkt sich die Zeile, an der das Menü oder die Karte Info steht. */
function markMenu(id: string, t: Tree, ln: Lines): void {
  if (t.menu === id || (t.menu === undefined && ln.info?.id === id && ln.roots !== undefined)) ln.menuAt = ln.n
}

/** ⋯ am rechten Rand einer Zeile: beim Hovern sichtbar, bei offenem Menü immer. */
function menuDots($: any, el: any, id: string, t: Tree): any {
  const { Box, Button } = el
  return (
    <Box position="absolute" right={0} top={0} {...(t.menu === id ? {} : { display: 'none', hover: { display: 'flex' } })}>
      <Button key={`menu:${id}`} plain dimColor onPress={() => toggleMenu($, id)}>
        ⋯
      </Button>
    </Box>
  )
}

/**
 * Schwebendes Menü unter der Zeile mit ⋯. Es steht als letztes Kind im Baum, damit es über den
 * Zeilen liegt: was später gezeichnet wird, liegt oben.
 */
function menuCard($: any, el: any, t: Tree, ln: Lines): any {
  const { Box, Button, Text } = el
  const cardId = t.menu ?? ln.info?.id
  if (cardId === undefined || ln.menuAt === undefined) return ''
  const path = ln.site ? cardId.slice(ln.site.length + 1) : cardId
  const key = siteKey(ln.site, path)
  const root = ln.roots?.find(w => w.root === path)
  let entries: any[]
  if (t.menu === undefined) {
    // Die Karte Info steht im Fluss unter ihrer Zeile (infoCard); hier nur die Fläche, die sie schließt.
    entries = []
  } else if (cardId === ADD_MENU) {
    entries = [
      <Button key="add-workspace" plain onPress={() => addWorkspace($)}>
        Workspace hinzufügen
      </Button>,
    ]
  } else {
    entries = []
    if (!root || root.state !== 'missing') {
      entries.push(
        <Button key={`start:${key}`} plain onPress={() => startSession($, path)}>
          Session starten
        </Button>,
      )
    }
    if (root) {
      entries.push(
        <Button key={`info:${key}`} plain onPress={() => showInfo($, path)}>
          Info
        </Button>,
        <Button key={`remove:${key}`} plain onPress={() => removeWorkspace($, path)}>
          Aus der Liste nehmen
        </Button>,
      )
    }
  }
  // In der unteren Hälfte des sichtbaren Fensters öffnet die Karte über der Zeile, sonst darunter;
  // das Menü der Titelzeile (menuAt -1) immer darunter.
  const height = entries.length + MENU_ROWS - 1
  const onScreen = ln.before + ln.menuAt - ln.offset
  const top = ln.menuAt >= 0 && onScreen > ln.rows / 2 ? Math.max(0, ln.menuAt - height) : ln.menuAt + 1
  // Unsichtbare Fläche über dem ganzen Baum, unter der Karte: ein Klick daneben schließt das Menü.
  // Geschützte Leerzeichen sind schmaler als eine Spalte: reichlich füllen, der Rest wird abgeschnitten.
  const blank = '\u00a0'.repeat(Math.max(1, ln.columns) * 4)
  const backdrop = (
    <Box position="absolute" top={0} left={0} right={0} overflow="hidden" flexDirection="column">
      {Array.from({ length: ln.n }, (_, i) => (
        <Button key={`shut-${ln.site ? `${ln.site}-` : ''}${i}`} plain onPress={() => closeMenu($)}>
          {blank}
        </Button>
      ))}
    </Box>
  )
  if (t.menu === undefined) return [backdrop]
  return [
    backdrop,
    <Box
      position="absolute"
      right={0}
      top={top}
      flexDirection="column"
      paddingX={1}
      borderStyle="round"
      borderColor={MENU_BORDER}
      backgroundColor={MENU_BG}
    >
      {entries}
    </Box>,
  ]
}

/** Zeigt eine Datei nur lesend im Pane der Ansicht, ohne Rückfrage. Wirft nie. */
async function showFile($: any, path: string): Promise<void> {
  const name = path.slice(path.lastIndexOf('/') + 1)
  await closeMenu($)
  await update($, viewer, () => ({ path, isCut: false, isReading: true }))
  $.ui.open({ id: VIEW_PANE, title: name }).catch(() => undefined)
  let next: Viewer
  try {
    const size: number = (await $.fs.stat(path)).size
    const text: string = await $.fs.read(path, { length: VIEW_BYTES })
    next = text.includes('\u0000')
      ? { path, error: 'Binärdatei, keine Anzeige', isCut: false, isReading: false }
      : { path, text, isCut: size > VIEW_BYTES, isReading: false }
  } catch (err) {
    next = { path, error: `nicht lesbar (${err instanceof Error ? err.message : String(err)})`, isCut: false, isReading: false }
  }
  await update($, viewer, v => (v.path === path ? next : v))
}

/** Klappt einen Ordner auf und liest seine Ebene, oder klappt ihn mit allem darunter zu. */
async function toggleFolder($: any, path: string): Promise<void> {
  let isOpening = false
  await update($, tree, t => {
    if (!t.open[path]) {
      isOpening = true
      return { ...t, open: { ...t.open, [path]: true }, menu: undefined }
    }
    const open = { ...t.open }
    for (const p of closing(open, path)) delete open[p]
    return { ...t, open, menu: undefined }
  })
  if (isOpening) await loadLevel($, path)
}

/** Reiht ein Sammeln ein; der Aufrufer wartet nicht darauf. */
function schedule($: any, search: boolean): Promise<void> {
  queue = queue.then(() => collect($, search))
  return queue
}

/** Sammeln wie beim Start (Knopf ↻, `/cockpit`). */
export function refresh($: any): Promise<void> {
  return schedule($, true)
}

/**
 * Kurzer, fester Schlüssel einer Zeile mit Hover: Pfade sind zu lang. Aufgedeckt wird eine Box mit
 * `position: "absolute"` am rechten Rand; im Fluss deckt die Desktop-App nichts auf.
 */
function scopeOf(prefix: string, text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `${prefix}-${(h >>> 0).toString(16)}`
}

/** Ein Pfad relativ zum Ordner über der Vault-Root, etwa `§AIBOS/M-Module`; sonst unverändert. */
function shortPath(path: string, vaultRoot: string | undefined): string {
  if (!vaultRoot) return path
  const above = vaultRoot.slice(0, vaultRoot.lastIndexOf('/') + 1)
  return path.startsWith(above) ? path.slice(above.length) : path
}

/** Symbol einer Datei unter Einstellungen: Vault-Root wie ein Workspace, Home, sonst ein Projekt. */
function settingsIcon(origin: string, vaultRoot: string | undefined): string {
  if (origin === vaultRoot) return ICON_WORKSPACE
  if (origin === '~' || origin.startsWith('~/')) return ICON_HOME
  return ICON_PROJECT
}

// Arten von Paketen im Toolkit nach dem Präfix des Paketnamens (Spec 06 von AIBOS, Namensschema).
const KINDS: { prefix: string; title: string; icon: string }[] = [
  { prefix: 'assistant-', title: 'Assistenten', icon: '👤' },
  { prefix: 'skill-', title: 'Skills', icon: '🛠️' },
  { prefix: 'worker-', title: 'Worker', icon: '🐴' },
  { prefix: 'knowledge-', title: 'Wissen', icon: '📚' },
  { prefix: 'app-', title: 'Apps', icon: '📱' },
  { prefix: 'mod-', title: 'Mods', icon: '🔌' },
  { prefix: 'distribution-', title: 'Distributionen', icon: '📦' },
  { prefix: 'tutorial-', title: 'Tutorials', icon: '🎓' },
]
const ICON_OTHER = '📎'

/** Symbol einer Gruppe unter Toolkit. */
function groupIcon(title: string): string {
  return KINDS.find(k => k.title === title)?.icon ?? ICON_OTHER
}

type Item = { key: string; name: string; version: string; detail: string; isActive: boolean }

/** Pakete nach Art gruppiert; der Assistent der Session ist markiert, auch ohne Paket. */
function groupPackages(packages: Package[], assistant: string | undefined): { title: string; items: Item[] }[] {
  const groups = new Map<string, Item[]>()
  const add = (title: string, item: Item) => groups.set(title, [...(groups.get(title) ?? []), item])
  let isAssistantListed = false
  for (const p of packages) {
    const kind = KINDS.find(k => p.name.startsWith(k.prefix))
    const name = kind ? p.name.slice(kind.prefix.length) : p.name
    const isActive = kind?.prefix === 'assistant-' && name === assistant
    if (isActive) isAssistantListed = true
    const detail = [p.name, p.source, p.project].filter(Boolean).join(' · ')
    add(kind?.title ?? 'Sonstige', { key: `${p.project}/${p.name}`, name, version: p.version, detail, isActive })
  }
  if (assistant && !isAssistantListed) {
    add('Assistenten', { key: `assistant/${assistant}`, name: assistant, version: '', detail: '', isActive: true })
  }
  const order = [...KINDS.map(k => k.title), 'Sonstige']
  return order.filter(t => groups.has(t)).map(title => ({ title, items: groups.get(title) ?? [] }))
}

/**
 * Schwebende Karte mit dem Detail eines Eintrags (Paket, Hub, Workspace), als Kind seiner Zeile: sichtbar nur beim Drüberfahren.
 * Über der Zeile, wie das Kontextmenü in der unteren Fensterhälfte; die Zeilen darüber sind früher
 * gezeichnet, die Karte liegt also über ihnen. Nur wenn darüber im Fenster kein Platz ist, darunter.
 */
function tipCard(el: any, detail: string, line: number, offset: number): any {
  const { Box, Text } = el
  const top = line - offset >= TIP_ROWS ? -TIP_ROWS : 1
  return (
    <Box
      position="absolute"
      left={0}
      right={0}
      top={top}
      display="none"
      hover={{ display: 'flex' }}
      paddingX={1}
      overflow="hidden"
      borderStyle="round"
      borderColor={MENU_BORDER}
      backgroundColor={MENU_BG}
    >
      <Text dimColor wrap="truncate-end">{detail}</Text>
    </Box>
  )
}

/** Symbol eines Ordners im Baum. */
function folderIcon(entry: TreeEntry): string {
  if (entry.isProject) return ICON_PROJECT
  if (entry.path.endsWith(`/@Package/${entry.name}`)) return ICON_PACKAGE
  if (entry.name.startsWith('@')) return ICON_DRAWER
  return ICON_FOLDER
}

/** Die Zeilen unter einem aufgeklappten Ordner, rekursiv, nur aus dem Zustand des Baums. */
function levelRows($: any, el: any, path: string, t: Tree, ln: Lines): any[] {
  const { Box, Text, Button } = el
  const level = t.levels[path]
  if (!level) {
    ln.n++
    return [<Text dimColor>liest …</Text>]
  }
  const rows: any[] = []
  if (level.error || level.entries.length === 0) ln.n++
  if (level.error) rows.push(<Text dimColor>⚠ {level.error}</Text>)
  else if (level.entries.length === 0) rows.push(<Text dimColor>leer</Text>)
  for (const entry of level.entries) {
    if (!entry.isDir) {
      ln.n++
      rows.push(
        <Box paddingLeft={2}>
          <Button key={`file:${siteKey(ln.site, entry.path)}`} plain onPress={() => showFile($, entry.path)}>
            <Text>{entry.name}</Text>
          </Button>
        </Box>,
      )
      continue
    }
    const isOpen = !!t.open[entry.path]
    const label = (
      <Text>
        {folderIcon(entry)} {entry.name}
        {entry.isGit ? ` ${ICON_GIT}` : ''}
      </Text>
    )
    rows.push(folderRow($, el, entry.path, label, t, ln))
    if (isOpen) {
      rows.push(
        <Box flexDirection="column" paddingLeft={2}>
          {levelRows($, el, entry.path, t, ln)}
        </Box>,
      )
    }
  }
  return rows
}

/**
 * Karte Info im Fluss unter der Zeile ihres Workspace: Sie schiebt die folgenden Zeilen nach unten,
 * ihre Zeilen brechen um und werden nie abgeschnitten; reicht der Platz nicht, scrollt das Pane (Memo 61, B82).
 */
function infoCard(el: any, w: Workspace, t: Tree, ln: Lines): any {
  if (t.menu !== undefined || ln.info?.id !== w.root) return ''
  const { Box, Text } = el
  const lines = ln.info.lines
  const inner = Math.max(20, ln.columns - 8)
  ln.n += lines.reduce((n, text) => n + Math.max(1, Math.ceil(text.length / inner)), 0) + MENU_ROWS - 1
  return (
    <Box key={scopeOf('info', w.root)} flexDirection="column" paddingX={1} marginLeft={2} borderStyle="round" borderColor={MENU_BORDER} backgroundColor={MENU_BG}>
      {lines.map((text, i) => (
        <Text key={`info-${i}`} wrap="wrap">
          {text}
        </Text>
      ))}
    </Box>
  )
}

/** Die Zeilen des Abschnitts Workspaces: je Workspace ein Baum ab seiner Vault-Root. */
function workspaceRows($: any, el: any, b: Blueprint, t: Tree, ln: Lines): any[] {
  const { Box, Text } = el
  const rows: any[] = []
  ln.roots = b.workspaces
  // Das Menü der Titelzeile steht über der ersten Zeile des Abschnitts.
  if (t.menu === ADD_MENU) ln.menuAt = -1
  if (b.workspacesError || !b.isSearched || b.workspaces.length === 0) ln.n++
  if (b.workspacesError) rows.push(<Text dimColor>⚠ {b.workspacesError}</Text>)
  else if (!b.isSearched) rows.push(<Text dimColor>noch nicht gesucht</Text>)
  else if (b.workspaces.length === 0) rows.push(<Text dimColor>Keine Workspaces in der Liste. Suchen mit: aibos --workspaces --scan</Text>)
  for (const w of b.workspaces) {
    const sign = KIND_SIGNS[w.kind]
    const stateHint = STATE_HINTS[w.state]
    const tip = [w.version ? `AIBOS ${w.version}` : 'ohne Version', w.root].join(' · ')
    const label = (
      <Text dimColor={stateHint !== undefined}>
        {ICON_WORKSPACE} {w.name}
        {sign ? ` ${sign}` : ''}
        {stateHint ? ` · ${stateHint}` : ''}
      </Text>
    )
    // Ein fehlender Workspace ist nicht aufklappbar, sein Baum wird nicht gelesen (F73); ⋯ hat er doch.
    if (w.state === 'missing') {
      const id = siteKey(ln.site, w.root)
      const line = ln.before + ln.n
      markMenu(id, t, ln)
      ln.n++
      rows.push(
        <Box key={scopeOf('row', id)} flexDirection="row" width="100%" paddingLeft={2}>
          {label}
          {menuDots($, el, id, t)}
          {tipCard(el, tip, line, ln.offset)}
        </Box>,
      )
      rows.push(infoCard(el, w, t, ln))
      continue
    }
    const isOpen = !!t.open[w.root]
    rows.push(folderRow($, el, w.root, label, t, ln, tip))
    rows.push(infoCard(el, w, t, ln))
    if (isOpen) {
      rows.push(
        <Box flexDirection="column" paddingLeft={2}>
          {levelRows($, el, w.root, t, ln)}
        </Box>,
      )
    }
  }
  return rows
}

/** Die Zeilen eines Abschnitts, nur aus der Blaupause (Spec 01: Zeichnen ohne $.fs und $.process). */
/** Tokens kurz: 0.7k, 12k, 963k, 1.2M. */
export function short(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  const k = n / 1000
  return k < 10 ? `${k.toFixed(1)}k` : `${Math.round(k)}k`
}

/**
 * Abschnitt Monitor in Kurzform: je Zeile Input / Output / Kosten (Memo 26). Überfahren einer Zeile
 * zeigt die Einzelheiten als schwebende Karte wie im Toolkit. Nur Anzeige.
 */
function monitorRows(el: any, x: Monitor | undefined, view: { before: number; offset: number }): any[] {
  const { Box, Text } = el
  const rows: any[] = []
  const line = (key: string, label: string, value: string, detail?: string) => {
    const at = view.before + rows.length
    rows.push(
      <Box key={scopeOf('mon', key)} flexDirection="row" width="100%" paddingLeft={2}>
        <Text>
          <Text bold>{label}:</Text> {value}
        </Text>
        {detail ? tipCard(el, detail, at, view.offset) : ''}
      </Box>,
    )
  }
  if (!x || x.turns === 0) rows.push(<Box paddingLeft={2}><Text dimColor>noch kein Zug gezählt</Text></Box>)
  const cost = (usd: number | undefined) => (usd === undefined ? '' : ` / ${dollars(usd)}`)
  const estimate = x?.hasUnknownPrice ? 'Kosten geschätzt wie /cost, Preis eines Modells unbekannt' : 'Kosten geschätzt wie /cost; im Abo nicht verrechnet'
  if (x?.last) {
    const t = x.last
    line(
      'last',
      'Zug',
      `${short(inputOf(t))} / ${short(t.output)}${cost(x.lastCostUsd)}`,
      `Input ${grouped(inputOf(t))} (Cache gelesen ${grouped(t.cacheRead)}, geschrieben ${grouped(t.cacheWrite)}) · Output ${grouped(t.output)} · ${estimate}`,
    )
  }
  if (x && x.turns > 0) {
    line(
      'session',
      'Session',
      `${short(inputOf(x.total))} / ${short(x.total.output)}${cost(x.costUsd)}`,
      `${x.turns} ${x.turns === 1 ? 'Zug' : 'Züge'} seit dem Laden der Mod · Input ${grouped(inputOf(x.total))} · Output ${grouped(x.total.output)} · Kosten der ganzen Session, ${estimate}`,
    )
  }
  if (x?.contextWindow) {
    const pct = x.contextPercent === undefined ? '' : ` (${x.contextPercent} %)`
    const used = x.contextTokens === undefined ? '–' : short(x.contextTokens)
    line('context', 'Kontext', `${used} / ${short(x.contextWindow)}${pct}`)
  }
  return rows
}

function sectionBody(
  $: any,
  el: any,
  id: CockpitSection,
  b: Blueprint,
  t: Tree,
  closed: ClosedGroups,
  view?: Omit<Lines, 'n' | 'site'> & { monitor?: Monitor },
  ln: Lines = { n: 0, before: 0, offset: 0, rows: 40, columns: 60, site: '', ...view },
): any[] {
  const { Box, Text, Link, Button } = el
  const hint = (text: string) => <Text dimColor>⚠ {text}</Text>
  const d = b.data
  // Namen im Baum brechen nicht um; die Zeilen behalten ihre Breite und scrollen seitlich.
  if (id === 'projekt') {
    ln.site = 'p'
    if (!b.project) {
      ln.n++
      return [<Text dimColor>{b.data ? 'kein Projekt (kein Ordner mit @/ über dem Arbeitsverzeichnis)' : 'noch nicht gesammelt'}</Text>]
    }
    const project = b.project
    const label = (
      <Text>
        {ICON_PROJECT} {project.slice(project.lastIndexOf('/') + 1)} <Text dimColor>{project}</Text>
      </Text>
    )
    const rows: any[] = [folderRow($, el, project, label, t, ln)]
    if (t.open[project]) {
      rows.push(
        <Box flexDirection="column" paddingLeft={2}>
          {levelRows($, el, project, t, ln)}
        </Box>,
      )
    }
    return [
      <Box flexDirection="column" overflowX="scroll">
        {rows}
        {menuCard($, el, t, ln)}
      </Box>,
    ]
  }
  if (id === 'workspaces') {
    return [
      <Box flexDirection="column" overflowX="scroll">
        {workspaceRows($, el, b, t, ln)}
        {menuCard($, el, t, ln)}
      </Box>,
    ]
  }
  if (id === 'monitor') return monitorRows(el, view?.monitor, { before: view?.before ?? 0, offset: view?.offset ?? 0 })
  if (id === 'kommando') {
    return [
      <Button key="side-chat" plain onPress={() => sideChat($)}>
        Seiten-Chat
      </Button>,
    ]
  }
  if (id === 'hubs') {
    if (!b.isSearched) return [<Text dimColor>noch nicht gesammelt</Text>]
    const rows: any[] = []
    for (const hub of b.hubs) {
      // Überfahren zeigt Herkunft und URL; ein verdeckter Hub steht gedimmt (Spec 02, Leiste; F69).
      const at = (view?.before ?? 0) + rows.length
      rows.push(
        <Box key={scopeOf('hub', `${hub.origin}/${hub.name}/${hub.url}`)} flexDirection="row" width="100%" gap={1}>
          <Link href={hub.url}>{hub.shadowed ? <Text dimColor>{hub.name}</Text> : hub.name}</Link>
          {hub.shadowed ? <Text dimColor>verdeckt</Text> : ''}
          {tipCard(el, `${hub.origin} · ${hub.url}`, at, view?.offset ?? 0)}
        </Box>,
      )
    }
    if (b.hubsError) rows.push(hint(b.hubsError))
    return rows
  }
  if (!d) return [<Text dimColor>noch nicht gesammelt</Text>]
  if (id === 'toolkit') {
    const rows: any[] = []
    for (const group of groupPackages(d.packages, d.assistant)) {
      const isOpen = !closed[group.title]
      rows.push(
        <Button key={`group-${group.title}`} plain onPress={() => toggleGroup($, group.title)}>
          {isOpen ? TREE_OPEN : TREE_CLOSED}
          {groupIcon(group.title)} <Text bold>{group.title}</Text>
          <Text dimColor> ({group.items.length})</Text>
        </Button>,
      )
      if (!isOpen) continue
      for (const item of group.items) {
        const scope = scopeOf('pkg', item.key)
        rows.push(
          <Box key={scope} flexDirection="row" width="100%" paddingLeft={ITEM_INDENT}>
            <Text>
              {item.name}
              {item.version ? ` ${item.version}` : ''}
              {item.isActive ? <Text dimColor> · aktiv</Text> : ''}
            </Text>
            {item.detail ? tipCard(el, item.detail, (view?.before ?? 0) + rows.length, view?.offset ?? 0) : ''}
          </Box>,
        )
      }
    }
    if (rows.length === 0) rows.push(<Text dimColor>keine Pakete</Text>)
    if (d.packagesError) rows.push(hint(d.packagesError))
    return rows
  }
  const rows: any[] = []
  for (const g of d.settings) {
    // Klappbar wie die Gruppen des Toolkits; der Schlüssel trennt sie von deren Titeln.
    const group = `settings:${g.origin}`
    const isOpen = !closed[group]
    rows.push(
      <Button key={`group-${group}`} plain onPress={() => toggleGroup($, group)}>
        {isOpen ? TREE_OPEN : TREE_CLOSED}
        {settingsIcon(g.origin, d.vaultRoot)} <Text bold>{shortPath(g.origin, d.vaultRoot)}</Text>
        <Text dimColor> ({g.settings.length})</Text>
      </Button>,
    )
    if (!isOpen) continue
    if (g.error) rows.push(<Box paddingLeft={ITEM_INDENT}>{hint(g.error)}</Box>)
    for (const st of g.settings) {
      rows.push(
        <Box paddingLeft={ITEM_INDENT}>
          <Text>
            {st.key}: <Text dimColor>{st.value}</Text>
          </Text>
        </Box>,
      )
    }
  }
  if (d.settings.length === 0) rows.push(<Text dimColor>keine Dateien</Text>)
  return rows
}

/** Klappt einen Abschnitt auf oder zu. */
async function toggle($: any, id: CockpitSection): Promise<void> {
  await closeMenu($)
  await update($, sections, o => ({ ...o, [id]: !o[id] }))
}

/** Zahl der Einträge eines Abschnitts (wie in der Zusammenfassung von `/cockpit`). */
function countOf(id: CockpitSection, b: Blueprint): number | undefined {
  const d = b.data
  if (id === 'workspaces' || id === 'hubs') return b.isSearched ? (id === 'hubs' ? b.hubs : b.workspaces).length : undefined
  if (id === 'projekt' || id === 'monitor' || id === 'kommando') return undefined
  if (!d) return undefined
  if (id === 'toolkit') return groupPackages(d.packages, d.assistant).reduce((n, g) => n + g.items.length, 0)
  return d.settings.length
}

/**
 * Antwort von `/cockpit`: die Blaupause in wenigen Zeilen, ohne Modell (Spec 01 und 02, *Befehl /cockpit*; F72, F76).
 * Ein Hinweis eines Abschnitts steht in seiner Zeile (*Fehlerfälle*).
 */
export function summaryText(b: Blueprint, m: Monitor): string {
  const d = b.data
  const out = ['AIBOS Cockpit']
  if (!d) {
    out.push('noch nicht gesammelt')
  } else {
    const groups = groupPackages(d.packages, d.assistant)
    const items = groups.flatMap(g => g.items)
    const names = items.map(i => (i.detail ? `${i.detail.split(' · ')[0]} ${i.version}` : `Assistent ${i.name}`).trim())
    const warn = (text?: string) => (text ? ` ⚠ ${text}` : '')
    out.push(`Toolkit (${items.length}): ${names.join('; ') || 'keine'}${warn(d.packagesError)}`)
    const settingsError = d.settings.find(g => g.error)?.error
    out.push(`Einstellungen (${d.settings.length} ${d.settings.length === 1 ? 'Datei' : 'Dateien'})${warn(settingsError)}`)
    const hubs = b.hubs.map(h => `${h.name} (${h.origin}${h.shadowed ? ', verdeckt' : ''})`)
    out.push(`Hubs (${b.hubs.length}): ${hubs.join(', ')}${warn(b.hubsError)}`)
  }
  const monitor: string[] = []
  if (m.turns > 0) monitor.push(`Session ${short(inputOf(m.total))} / ${short(m.total.output)}${m.costUsd === undefined ? '' : ` / ${dollars(m.costUsd)}`}`)
  if (m.contextWindow) {
    const used = m.contextTokens === undefined ? '–' : short(m.contextTokens)
    monitor.push(`Kontext ${used} / ${short(m.contextWindow)}${m.contextPercent === undefined ? '' : ` (${m.contextPercent} %)`}`)
  }
  out.push(`Monitor: ${monitor.join('; ') || 'noch kein Zug gezählt'}`)
  const wsNames = b.workspaces.map(w => `${w.name} (${[w.kind, STATE_HINTS[w.state]].filter(Boolean).join(', ')})`)
  const ws = b.isSearched ? `Workspaces (${b.workspaces.length}): ${wsNames.join(', ') || 'keine'}` : 'Workspaces: noch nicht gesucht'
  out.push(`${ws}${b.workspacesError ? ` ⚠ ${b.workspacesError}` : ''}`)
  out.push(`Projekt: ${b.project ? b.project.slice(b.project.lastIndexOf('/') + 1) : 'keines'}`)
  return out.join('\n')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Der Befehl /cockpit (Spec 01): angemeldet nach dem Start, ohne auf etwas zu warten.
    $.command.register({ name: 'cockpit', description: 'AIBOS Cockpit öffnen, neu sammeln und kurz zusammenfassen' }).catch(() => undefined)
    // Ob eine Oberfläche das Pane zeigt, entscheidet sie; ein Fehler hier hält den Start nicht auf.
    $.ui.open({ id: PANE, title: TITLE }).catch(() => undefined)
    // Nach dem Start, nicht darin: der Chat wartet nicht auf das Sammeln.
    $.clock.after(0, () => void schedule($, true))
    return started
  })

  // /cockpit: Pane öffnen, wie ↻ sammeln, dann die Blaupause als Text. Der Text ist nur für den
  // Menschen; er geht in keine Anfrage an das Modell (keine Tokens, Spec 01, Grenzen).
  on('command.run', { command: 'cockpit' }, async $ => {
    $.ui.open({ id: PANE, title: TITLE }).catch(() => undefined)
    await closeMenu($)
    await refresh($)
    const text = summaryText(await read($, blueprint), await read($, monitor))
    return { text, isTextDisplayOnly: true as const }
  })

  // Kosten und Kontext kommen von der Engine nach jedem Zug; die Mod liest nur mit.
  on('session.measure', async ($, e, next) => {
    const done = await next(e)
    await update($, monitor, x => ({
      ...x,
      // Was seit der letzten Messung dazukam, gilt als Kosten des letzten Zuges.
      lastCostUsd:
        e.cost?.usd !== undefined && x.costUsd !== undefined && e.cost.usd !== x.costUsd ? e.cost.usd - x.costUsd : x.lastCostUsd,
      costUsd: e.cost?.usd,
      hasUnknownPrice: e.cost?.hasUnknownPrice === true,
      contextTokens: e.context.tokens,
      contextWindow: e.context.window,
      contextPercent: e.context.percent,
    }))
    return done
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    // Verbrauch des Zuges für Monitor; nur die Hauptschleife, nur gezählte Züge.
    const usage = e.usage ?? done.usage
    if (e.agentId === undefined && usage) {
      const turn: Tokens = {
        input: usage.input_tokens,
        cacheRead: usage.cache_read_input_tokens,
        cacheWrite: usage.cache_creation_input_tokens,
        output: usage.output_tokens,
      }
      await update($, monitor, x => ({ ...x, last: turn, total: addTokens(x.total, turn), turns: x.turns + 1 }))
    }
    // Nur am Ende eines Zuges der Hauptschleife, ohne Suche nach Workspaces; mit Suche, wenn der Zug
    // die Workspace-Liste geändert hat (Spec 02, Menüs der Workspaces).
    if (e.agentId === undefined) {
      const search = searchAtTurnEnd
      searchAtTurnEnd = false
      $.clock.after(0, () => void schedule($, search))
    }
    return done
  })

  // Die Mod liest nur mit: ändert ein Bash-Aufruf die Workspace-Liste, sammelt sie am Zugende mit Suche.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && CHANGES_LIST.test(e.command)) searchAtTurnEnd = true
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: VIEW_PANE }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const { Box, Text, Markdown } = $.ui.resolve(e)
    const v = await read($, viewer)
    if (!v.path) return <Text dimColor>keine Datei gewählt</Text>
    return (
      <Box flexDirection="column" gap={1}>
        <Text dimColor wrap="truncate-start">{v.path}</Text>
        {v.isReading ? (
          <Text dimColor>liest …</Text>
        ) : v.error ? (
          <Text dimColor>⚠ {v.error}</Text>
        ) : (
          <Markdown text={viewText(v.path, v.text ?? '', v.isCut)} />
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    // Nur die Desktop-App zeichnet das Cockpit (Spec 01, Grenzen).
    if (e.surface !== 'desktop') return next(e)
    const el = $.ui.resolve(e)
    const { Box, Text, Button } = el
    const b = await read($, blueprint)
    const open = await read($, sections)
    const t = await read($, tree)
    const closed = await read($, groups)
    const usage = await read($, monitor)
    const card = await read($, info)
    // Inhalte zuerst, damit die Zeilen über dem Baum gezählt sind (Lage des Menüs).
    const scroll = (e.props as any)?.scroll ?? {}
    let before = 1
    const bodies = new Map<CockpitSection, any[]>()
    for (const { id } of ORDER) {
      before += 2 // Abstand und Titelzeile
      if (!open[id]) continue
      const view = { before, offset: scroll.offset ?? 0, rows: scroll.bodyRows ?? 40, columns: (e.props as any)?.bodyColumns ?? 60, monitor: usage, info: card }
      const ln: Lines = { n: 0, site: '', ...view }
      const rows = sectionBody($, el, id, b, t, closed, view, ln)
      // Die Bäume zählen ihre Zeilen selbst; die anderen Abschnitte zeichnen eine Zeile je Eintrag.
      before += id === 'workspaces' || id === 'projekt' ? ln.n : rows.length
      bodies.set(id, rows)
    }
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Button key="refresh" onPress={() => closeMenu($).then(() => refresh($))}>↻</Button>
          <Text dimColor>{b.isCollecting ? 'sammelt …' : b.collectedAt ? 'aktuell' : 'noch nicht gesammelt'}</Text>
        </Box>
        {ORDER.map(({ id, title, icon }) => {
          const n = countOf(id, b)
          return (
            <Box flexDirection="column">
              <Box
                key={`head-${id}`}
                flexDirection="row"
                justifyContent="space-between"
                alignItems="center"
                width="100%"
                paddingX={1}
                backgroundColor={HEADER_BG}
                hover={{ backgroundColor: HEADER_BG_HOVER }}
              >
                <Button key={`toggle-${id}`} plain onPress={() => toggle($, id)}>
                  <Text size="heading">{icon} </Text>
                  <Text size="heading" weight="semibold">{title}</Text>
                  {n === undefined ? '' : <Text size="heading" dimColor> ({n})</Text>}
                </Button>
                <Box flexDirection="row" gap={1}>
                  {id === 'workspaces' ? (
                    <Button key={`menu:${ADD_MENU}`} plain dimColor onPress={() => toggleAddMenu($)}>
                      ⋯
                    </Button>
                  ) : (
                    ''
                  )}
                  <Button key={`chevron-${id}`} plain dimColor onPress={() => toggle($, id)}>
                    <Text>{(open[id] ? TREE_OPEN : TREE_CLOSED).trim()}</Text>
                  </Button>
                </Box>
              </Box>
              {open[id] && (
                <Box flexDirection="column" paddingLeft={2}>
                  {bodies.get(id)}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
