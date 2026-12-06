import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Blueprint, CockpitSection, OpenSections } from '../types'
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
    const rows: any[] = [<Text>Assistent: {d.assistant ?? <Text dimColor>keiner</Text>}</Text>]
    for (const p of d.packages) {
      rows.push(
        <Text>
          {p.name} {p.version} <Text dimColor>· {p.source} · {shortPath(p.project, d.vaultRoot)}</Text>
        </Text>,
      )
    }
    if (d.packagesError) rows.push(hint(d.packagesError))
    return rows
  }
  const rows: any[] = []
  for (const g of d.settings) {
    rows.push(<Text bold>{shortPath(g.origin, d.vaultRoot)}</Text>)
    if (g.error) rows.push(hint(g.error))
    for (const st of g.settings) rows.push(<Text>  {st.key}: <Text dimColor>{st.value}</Text></Text>)
  }
  if (d.settings.length === 0) rows.push(<Text dimColor>keine Dateien</Text>)
  return rows
}

/** Zahl der Einträge eines Abschnitts (wie in der Zusammenfassung von `/cockpit`). */
function countOf(id: CockpitSection, b: Blueprint): number | undefined {
  const d = b.data
  if (id === 'workspaces') return b.isSearched ? b.workspaces.length : undefined
  if (!d) return undefined
  if (id === 'hubs') return d.hubs.length
  if (id === 'bausteine') return d.packages.length + (d.assistant ? 1 : 0)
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
              <Button key={`toggle-${id}`} onPress={() => update($, sections, o => ({ ...o, [id]: !o[id] }))}>
                {open[id] ? '▾' : '▸'} {title}{n === undefined ? '' : ` (${n})`}
              </Button>
              {open[id] && <Box flexDirection="column">{sectionBody(el, id, b)}</Box>}
            </Box>
          )
        })}
      </Box>
    )
  })
}
