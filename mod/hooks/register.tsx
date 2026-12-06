import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Blueprint, CockpitSection, OpenSections, Package } from '../types'
import { readData, type ReadText } from './data'
import { findWorkspaces, type Exists, type RunAibos } from './workspaces'

// AIBOS Cockpit (mod-aibos-cockpit 0.1.0), Spezifikation: MMC-Cockpit, @Spec/01.
// Schritt 4: Blaupause in $.state und Sammeln. Schritt 5: Leiste. Gesammelt wird nie im Zeichnen und nie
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

export const PANE = 'aibos-cockpit'
const TITLE = 'AIBOS Cockpit'
const ORDER: { id: CockpitSection; title: string }[] = [
  { id: 'hubs', title: 'Hubs' },
  { id: 'bausteine', title: 'Bausteine' },
  { id: 'einstellungen', title: 'Einstellungen' },
  { id: 'workspaces', title: 'Workspaces' },
]

// Graue Fläche der Titelzeilen, halbtransparent, damit sie im hellen und im dunklen Modus passt.
const HEADER_BG = 'rgba(128, 128, 128, 0.15)'
const HEADER_BG_HOVER = 'rgba(128, 128, 128, 0.25)'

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
  const collectedAt: number = await $.clock.now()
  await update($, blueprint, b => ({ ...b, ...next, isCollecting: false, collectedAt }))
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

/** Die Zeilen eines Abschnitts, nur aus der Blaupause (Spec 01: Zeichnen ohne $.fs und $.process). */
function sectionBody(el: any, id: CockpitSection, b: Blueprint): any[] {
  const { Box, Text, Link } = el
  const hint = (text: string) => <Text dimColor>⚠ {text}</Text>
  const d = b.data
  if (id === 'workspaces') {
    const rows: any[] = []
    if (b.workspacesError) rows.push(hint(b.workspacesError))
    else if (!b.isSearched) rows.push(<Text dimColor>noch nicht gesucht</Text>)
    else if (b.workspaces.length === 0) rows.push(<Text dimColor>keine Workspaces gefunden</Text>)
    for (const w of b.workspaces) rows.push(<Text>{w.name} <Text dimColor>{w.root}</Text></Text>)
    return rows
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
        const scope = `pkg-${item.key}`
        rows.push(
          <Box flexDirection="column" paddingLeft={2} hover={{ scope }}>
            <Text>
              {item.name}
              {item.version ? ` ${item.version}` : ''}
              {item.isActive ? <Text dimColor> · aktiv</Text> : ''}
            </Text>
            {item.detail && (
              <Box display="none" hover={{ scope, display: 'flex' }}>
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
function toggle($: any, id: CockpitSection): Promise<unknown> {
  return update($, sections, o => ({ ...o, [id]: !o[id] }))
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

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    // Nur die Desktop-App zeichnet das Cockpit (Spec 01, Grenzen).
    if (e.surface !== 'desktop') return next(e)
    const el = $.ui.resolve(e)
    const { Box, Text, Button } = el
    const b = await read($, blueprint)
    const open = await read($, sections)
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Button key="refresh" onPress={() => refresh($)}>↻</Button>
          <Text dimColor>{b.isCollecting ? 'sammelt …' : b.collectedAt ? 'aktuell' : 'noch nicht gesammelt'}</Text>
        </Box>
        {ORDER.map(({ id, title }) => {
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
                  <Text size="heading" weight="semibold">{title}</Text>
                  {n === undefined ? '' : <Text size="heading" dimColor> ({n})</Text>}
                </Button>
                <Button key={`chevron-${id}`} plain dimColor onPress={() => toggle($, id)}>
                  <Text size="heading">{open[id] ? '▾' : '▸'}</Text>
                </Button>
              </Box>
              {open[id] && (
                <Box flexDirection="column" paddingLeft={2}>
                  {sectionBody(el, id, b)}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
