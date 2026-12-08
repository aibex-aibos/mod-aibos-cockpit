import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Blueprint, CockpitSection, OpenSections, Package, Tree, TreeEntry, Viewer } from '../types'
import { readData, type ReadText } from './data'
import { closing, readLevel, VIEW_BYTES, viewText, type KindOf } from './tree'
import { findWorkspaces, type Exists, type RunAibos } from './workspaces'

// AIBOS Cockpit (mod-aibos-cockpit 0.1.0), Spezifikation: MMC-Cockpit, @Spec/01.
// Schritt 4: Blaupause in $.state und Sammeln. Schritt 5: Leiste. Schritt 6: Baum. Gesammelt wird nie im Zeichnen und nie
// im Session-Start selbst, sondern danach über $.clock.after (Spec 01, Sammeln und Blaupause).

const EMPTY: Blueprint = { workspaces: [], isSearched: false, isCollecting: false }

// Tag ändern, wenn sich die Felder der Blaupause ändern: ein alter Wert wird dann verworfen.
export const blueprint = atom({ plugin: 'aibos-cockpit', key: 'blueprint' } as const, EMPTY, {
  shape: 'blueprint-1',
})

// Beim Start sind alle Abschnitte aufgeklappt außer Workspaces (F7).
const OPEN_AT_START: OpenSections = { hubs: true, bausteine: true, einstellungen: true, workspaces: false }
export const sections = atom({ plugin: 'aibos-cockpit', key: 'sections' } as const, OPEN_AT_START, {
  shape: 'sections-1',
})

// Baum der Workspaces: aufgeklappte Ordner und ihre zuletzt gelesenen Ebenen (Spec 01, Baum).
const NO_TREE: Tree = { open: {}, levels: {} }
export const tree = atom({ plugin: 'aibos-cockpit', key: 'tree' } as const, NO_TREE, { shape: 'tree-1' })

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

// Ansicht einer Datei aus dem Baum, nur lesend, in einem eigenen Pane.
const NO_VIEW: Viewer = { isCut: false, isReading: false }
export const viewer = atom({ plugin: 'aibos-cockpit', key: 'viewer' } as const, NO_VIEW, { shape: 'viewer-1' })
export const VIEW_PANE = 'aibos-cockpit-file'

export const PANE = 'aibos-cockpit'
const TITLE = 'AIBOS Cockpit'
const ORDER: { id: CockpitSection; title: string; icon: string }[] = [
  { id: 'hubs', title: 'Hubs', icon: '🌐' },
  { id: 'bausteine', title: 'Bausteine', icon: '🧩' },
  { id: 'einstellungen', title: 'Einstellungen', icon: '⚙️' },
  { id: 'workspaces', title: 'Workspaces', icon: '🏵️' },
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

/** Sammelt Hubs, Bausteine, Einstellungen und, mit `search`, die Workspaces. Wirft nie. */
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
    if (search) {
      const run: RunAibos = args =>
        $.process.run([`${home}/.aibos/bin/aibos`, ...args], { timeoutMs: AIBOS_TIMEOUT_MS })
      const exists: Exists = async path => {
        try {
          await $.fs.stat(path)
          return true
        } catch {
          return false
        }
      }
      const found = await findWorkspaces(run, exists)
      next = { ...next, workspaces: found.workspaces, workspacesError: found.error, isSearched: true }
    }
  } catch (err) {
    // Nur ein Fehler außerhalb der Lesefunktionen kommt hierher; die alte Blaupause bleibt.
    next = {}
    await $.ui.status(`AIBOS Cockpit: Sammeln gescheitert (${err instanceof Error ? err.message : String(err)})`)
  }
  // Die aufgeklappten Ebenen des Baums neu lesen (Spec 01, Sammeln und Blaupause).
  const t = await read($, tree)
  await Promise.all(Object.keys(t.open).map(path => loadLevel($, path)))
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
}

/** Öffnet oder schließt das Menü eines Ordners. */
function toggleMenu($: any, path: string): Promise<unknown> {
  return update($, tree, t => ({ ...t, menu: t.menu === path ? undefined : path }))
}

/** Menüpunkt „Session starten“: schreibt den Auftrag ins Eingabefeld; abgeschickt wird von Hand. */
async function startSession($: any, path: string): Promise<void> {
  await update($, tree, t => ({ ...t, menu: undefined }))
  await $.prompt.fill({ text: `Starte eine Session in ${path}` })
}

/**
 * Zählt die Zeilen des Baums beim Zeichnen; merkt sich die Zeile mit offenem Menü. `before` sind die
 * Zeilen des Panes über dem Baum, `offset` und `rows` das sichtbare Fenster (geschätzt, in Zeilen).
 */
type Lines = { n: number; menuAt?: number; before: number; offset: number; rows: number; columns: number }

/** Höhe der Menükarte: Rahmen, ein Eintrag, Rahmen. */
const MENU_ROWS = 3

/** Zeile eines Ordners: Klick klappt, beim Hovern erscheint ⋯ am rechten Rand. */
function folderRow($: any, el: any, path: string, label: any, t: Tree, ln: Lines): any {
  const { Box, Button } = el
  const isOpen = !!t.open[path]
  if (t.menu === path) ln.menuAt = ln.n
  ln.n++
  return (
    <Box key={scopeOf('row', path)} flexDirection="row" width="100%">
      <Button key={`dir:${path}`} plain onPress={() => toggleFolder($, path)}>
        {isOpen ? TREE_OPEN : TREE_CLOSED}
        {label}
      </Button>
      <Box
        position="absolute"
        right={0}
        top={0}
        {...(t.menu === path ? {} : { display: 'none', hover: { display: 'flex' } })}
      >
        <Button key={`menu:${path}`} plain dimColor onPress={() => toggleMenu($, path)}>
          ⋯
        </Button>
      </Box>
    </Box>
  )
}

/**
 * Schwebendes Menü unter der Zeile mit ⋯. Es steht als letztes Kind im Baum, damit es über den
 * Zeilen liegt: was später gezeichnet wird, liegt oben.
 */
function menuCard($: any, el: any, t: Tree, ln: Lines): any {
  const { Box, Button } = el
  const path = t.menu
  if (path === undefined || ln.menuAt === undefined) return ''
  // In der unteren Hälfte des sichtbaren Fensters öffnet die Karte über der Zeile, sonst darunter.
  const onScreen = ln.before + ln.menuAt - ln.offset
  const top = onScreen > ln.rows / 2 ? Math.max(0, ln.menuAt - MENU_ROWS) : ln.menuAt + 1
  // Unsichtbare Fläche über dem ganzen Baum, unter der Karte: ein Klick daneben schließt das Menü.
  // Geschützte Leerzeichen sind schmaler als eine Spalte: reichlich füllen, der Rest wird abgeschnitten.
  const blank = '\u00a0'.repeat(Math.max(1, ln.columns) * 4)
  const backdrop = (
    <Box position="absolute" top={0} left={0} right={0} overflow="hidden" flexDirection="column">
      {Array.from({ length: ln.n }, (_, i) => (
        <Button key={`shut-${i}`} plain onPress={() => closeMenu($)}>
          {blank}
        </Button>
      ))}
    </Box>
  )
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
      <Button key={`start:${path}`} plain onPress={() => startSession($, path)}>
        Session starten
      </Button>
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

// Arten von Bausteinen nach dem Präfix des Paketnamens (Spec 06 von AIBOS, Namensschema).
const KINDS: { prefix: string; title: string }[] = [
  { prefix: 'assistant-', title: 'Assistenten' },
  { prefix: 'skill-', title: 'Skills' },
  { prefix: 'worker-', title: 'Worker' },
  { prefix: 'knowledge-', title: 'Wissen' },
  { prefix: 'app-', title: 'Apps' },
  { prefix: 'mod-', title: 'Mods' },
  { prefix: 'distribution-', title: 'Distributionen' },
  { prefix: 'tutorial-', title: 'Tutorials' },
]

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
          <Button key={`file:${entry.path}`} plain onPress={() => showFile($, entry.path)}>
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

/** Die Zeilen des Abschnitts Workspaces: je Workspace ein Baum ab seiner Vault-Root. */
function workspaceRows($: any, el: any, b: Blueprint, t: Tree, ln: Lines): any[] {
  const { Box, Text } = el
  const rows: any[] = []
  if (b.workspacesError || !b.isSearched || b.workspaces.length === 0) ln.n++
  if (b.workspacesError) rows.push(<Text dimColor>⚠ {b.workspacesError}</Text>)
  else if (!b.isSearched) rows.push(<Text dimColor>noch nicht gesucht</Text>)
  else if (b.workspaces.length === 0) rows.push(<Text dimColor>keine Workspaces gefunden</Text>)
  for (const w of b.workspaces) {
    const isOpen = !!t.open[w.root]
    const label = (
      <Text>
        {ICON_WORKSPACE} {w.name} <Text dimColor>{w.root}</Text>
      </Text>
    )
    rows.push(folderRow($, el, w.root, label, t, ln))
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
function sectionBody($: any, el: any, id: CockpitSection, b: Blueprint, t: Tree, view?: Omit<Lines, 'n'>): any[] {
  const { Box, Text, Link } = el
  const hint = (text: string) => <Text dimColor>⚠ {text}</Text>
  const d = b.data
  // Namen im Baum brechen nicht um; die Zeilen behalten ihre Breite und scrollen seitlich.
  if (id === 'workspaces') {
    const ln: Lines = { n: 0, before: 0, offset: 0, rows: 40, columns: 60, ...view }
    return [
      <Box flexDirection="column" overflowX="scroll">
        {workspaceRows($, el, b, t, ln)}
        {menuCard($, el, t, ln)}
      </Box>,
    ]
  }
  if (!d) return [<Text dimColor>noch nicht gesammelt</Text>]
  if (id === 'hubs') {
    const rows: any[] = d.hubs.map(hub => (
      <Box flexDirection="row" gap={1}>
        <Link href={hub.url}>{hub.name}</Link>
        <Text dimColor>{hub.origin}</Text>
      </Box>
    ))
    if (d.hubsError) rows.push(hint(d.hubsError))
    return rows
  }
  if (id === 'bausteine') {
    const rows: any[] = []
    for (const group of groupPackages(d.packages, d.assistant)) {
      rows.push(<Text bold>{group.title}</Text>)
      for (const item of group.items) {
        const scope = scopeOf('pkg', item.key)
        rows.push(
          <Box key={scope} flexDirection="row" width="100%" paddingLeft={2}>
            <Text>
              {item.name}
              {item.version ? ` ${item.version}` : ''}
              {item.isActive ? <Text dimColor> · aktiv</Text> : ''}
            </Text>
            {item.detail && (
              <Box position="absolute" right={0} top={0} display="none" hover={{ display: 'flex' }}>
                <Text dimColor>{item.detail}</Text>
              </Box>
            )}
          </Box>,
        )
      }
    }
    if (rows.length === 0) rows.push(<Text dimColor>keine Bausteine</Text>)
    if (d.packagesError) rows.push(hint(d.packagesError))
    return rows
  }
  const rows: any[] = []
  for (const g of d.settings) {
    rows.push(<Text bold>{shortPath(g.origin, d.vaultRoot)}</Text>)
    if (g.error) rows.push(<Box paddingLeft={2}>{hint(g.error)}</Box>)
    for (const st of g.settings) {
      rows.push(
        <Box paddingLeft={2}>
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
  if (id === 'workspaces') return b.isSearched ? b.workspaces.length : undefined
  if (!d) return undefined
  if (id === 'hubs') return d.hubs.length
  if (id === 'bausteine') return groupPackages(d.packages, d.assistant).reduce((n, g) => n + g.items.length, 0)
  return d.settings.length
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Ob eine Oberfläche das Pane zeigt, entscheidet sie; ein Fehler hier hält den Start nicht auf.
    $.ui.open({ id: PANE, title: TITLE }).catch(() => undefined)
    // Nach dem Start, nicht darin: der Chat wartet nicht auf das Sammeln.
    $.clock.after(0, () => void schedule($, true))
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    // Nur am Ende eines Zuges der Hauptschleife, ohne Suche nach Workspaces.
    if (e.agentId === undefined) $.clock.after(0, () => void schedule($, false))
    return done
  })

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
    // Inhalte zuerst, damit die Zeilen über dem Baum gezählt sind (Lage des Menüs).
    const scroll = (e.props as any)?.scroll ?? {}
    let before = 1
    const bodies = new Map<CockpitSection, any[]>()
    for (const { id } of ORDER) {
      before += 2 // Abstand und Titelzeile
      if (!open[id]) continue
      if (id === 'workspaces') {
        bodies.set(id, sectionBody($, el, id, b, t, { before, offset: scroll.offset ?? 0, rows: scroll.bodyRows ?? 40, columns: (e.props as any)?.bodyColumns ?? 60 }))
      } else {
        const rows = sectionBody($, el, id, b, t)
        before += rows.length
        bodies.set(id, rows)
      }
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
                <Button key={`chevron-${id}`} plain dimColor onPress={() => toggle($, id)}>
                  <Text size="heading">{open[id] ? '▾' : '▸'}</Text>
                </Button>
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
