// Workspaces und Hubs für das AIBOS Cockpit aus AIBOS 0.8 (Spec 02: Workspaces, Hubs).
// Die Mod liest `aibos --workspaces --json` und `aibos --hubs --json` und übernimmt die
// Listen unverändert. Reine Funktionen: der Aufruf kommt von außen (in der Mod $.process.run).

import type { Hub, Workspace } from '../types'

export type RunResult = { exitCode: number; stdout: string; stderr: string }
/** Ruft `aibos` mit den Argumenten auf. */
export type RunAibos = (args: string[]) => Promise<RunResult>

type Found<T> = { items: T[]; error?: string }

function isObject(v: unknown): v is { [key: string]: unknown } {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Ruft `aibos <args>` auf und liest eine JSON-Liste; jeder Fehler wird zum Hinweis (Spec 02, Fehlerfälle). */
async function readList<T>(run: RunAibos, args: string[], item: (v: unknown) => T | undefined): Promise<Found<T>> {
  const call = `aibos ${args.join(' ')}`
  let res: RunResult
  try {
    res = await run(args)
  } catch (err) {
    return { items: [], error: `${call} nicht aufrufbar (${err instanceof Error ? err.message : String(err)})` }
  }
  if (res.exitCode !== 0) return { items: [], error: `${call} gescheitert (Exit ${res.exitCode})` }
  let parsed: unknown
  try {
    parsed = JSON.parse(res.stdout)
  } catch {
    return { items: [], error: `Ausgabe von ${call} nicht lesbar (kein JSON)` }
  }
  if (!Array.isArray(parsed)) return { items: [], error: `Ausgabe von ${call} nicht lesbar (keine Liste)` }
  const items: T[] = []
  for (const v of parsed) {
    const it = item(v)
    if (it === undefined) return { items: [], error: `Ausgabe von ${call} nicht lesbar (Eintrag ohne Pflichtfeld)` }
    items.push(it)
  }
  return { items }
}

function workspaceOf(v: unknown): Workspace | undefined {
  if (!isObject(v)) return undefined
  const { path, name, version, kind, state } = v
  if (typeof path !== 'string' || typeof name !== 'string' || typeof kind !== 'string' || typeof state !== 'string') return undefined
  return { name, root: path, kind, state, ...(typeof version === 'string' && version !== '' ? { version } : {}) }
}

function hubOf(v: unknown): Hub | undefined {
  if (!isObject(v)) return undefined
  const { name, url, origin, shadowed } = v
  if (typeof name !== 'string' || typeof url !== 'string' || typeof origin !== 'string') return undefined
  return { name, url, origin, shadowed: shadowed === true }
}

/** Workspaces in der Reihenfolge der Workspace-Liste (`aibos --workspaces --json`). */
export async function findWorkspaces(run: RunAibos): Promise<{ workspaces: Workspace[]; error?: string }> {
  const { items, error } = await readList(run, ['--workspaces', '--json'], workspaceOf)
  return error ? { workspaces: [], error } : { workspaces: items }
}

/** Die wirksame Hub-Liste (`aibos --hubs --json`, im Arbeitsverzeichnis der Session). */
export async function findHubs(run: RunAibos): Promise<{ hubs: Hub[]; error?: string }> {
  const { items, error } = await readList(run, ['--hubs', '--json'], hubOf)
  return error ? { hubs: [], error } : { hubs: items }
}
