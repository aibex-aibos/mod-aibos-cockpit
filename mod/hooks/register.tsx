import { atom, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Blueprint } from '../types'
import { readData, type ReadText } from './data'
import { findWorkspaces, type Exists, type RunAibos } from './workspaces'

// AIBOS Cockpit (mod-aibos-cockpit 0.1.0), Spezifikation: MMC-Cockpit, @Spec/01.
// Schritt 4: Blaupause in $.state und Sammeln. Gesammelt wird nie im Zeichnen und nie
// im Session-Start selbst, sondern danach über $.clock.after (Spec 01, Sammeln und Blaupause).

const EMPTY: Blueprint = { workspaces: [], isSearched: false, isCollecting: false }

// Tag ändern, wenn sich die Felder der Blaupause ändern: ein alter Wert wird dann verworfen.
export const blueprint = atom({ plugin: 'aibos-cockpit', key: 'blueprint' } as const, EMPTY, {
  shape: 'blueprint-1',
})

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

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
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
}
