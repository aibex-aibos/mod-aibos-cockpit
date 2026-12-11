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

// Info zu einem Workspace (Spec 02, Menüs der Workspaces; Memo 54, F88, F89).

const KIND_NAMES: { [kind: string]: string } = { cloud: 'Cloud-Drive', lokal: 'lokal', aibos: 'AIBOS-Drive', netz: 'Netz-Drive' }
const SERVICES: { [head: string]: string } = { GoogleDrive: 'Google Drive', OneDrive: 'OneDrive', Dropbox: 'Dropbox', Box: 'Box' }

/** Cloud-Dienst aus dem Pfad: `…/Library/CloudStorage/GoogleDrive-<konto>/…` wird „Google Drive (<konto>)“. */
export function cloudService(path: string, home: string): string | undefined {
  const dir = /\/Library\/CloudStorage\/([^/]+)/.exec(path)?.[1]
  if (dir) {
    const dash = dir.indexOf('-')
    const head = dash < 0 ? dir : dir.slice(0, dash)
    const rest = dash < 0 ? '' : dir.slice(dash + 1)
    const name = SERVICES[head] ?? head
    return rest ? `${name} (${rest})` : name
  }
  if (path.includes('/Library/Mobile Documents/')) return 'iCloud Drive'
  if (home && (path === `${home}/Dropbox` || path.startsWith(`${home}/Dropbox/`))) return 'Dropbox'
  return undefined
}

/** URL von `origin` aus dem Text einer `.git/config`. */
export function originUrl(config: string): string | undefined {
  let isOrigin = false
  for (const raw of config.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('[')) {
      isOrigin = /^\[remote\s+"origin"\]$/.test(line)
      continue
    }
    const url = isOrigin ? /^url\s*=\s*(.+)$/.exec(line)?.[1] : undefined
    if (url) return url.trim()
  }
  return undefined
}

/** Zeile zum Remote: bei GitHub `GitHub: github.com/<owner>/<repo>`, sonst `Remote: <url>` ohne Anmeldedaten. */
export function remoteLine(url: string): string {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url)
  return m ? `GitHub: github.com/${m[1]}/${m[2]}` : `Remote: ${url.replace(/\/\/[^@/]+@/, '//')}`
}

/** Zeilen der Karte Info: Pfad, Art (bei Cloud mit Dienst), Version mit Stand, Remote aus `.git/config`. */
export function infoLines(w: Workspace, home: string, gitConfig: string | null, stateHint?: string): string[] {
  const service = w.kind === 'cloud' ? cloudService(w.root, home) : undefined
  const lines = [
    `Pfad: ${w.root}`,
    `Art: ${KIND_NAMES[w.kind] ?? w.kind}${service ? ` · ${service}` : ''}`,
    `Version: ${w.version ? `AIBOS ${w.version}` : 'ohne Version'}${stateHint ? ` · ${stateHint}` : ''}`,
  ]
  const url = gitConfig === null ? undefined : originUrl(gitConfig)
  if (url) lines.push(remoteLine(url))
  return lines
}

/** Pfad aus `choose folder` von macOS: ohne Zeilenende und ohne `/` am Schluss (Memo 61). */
export function pickedPath(stdout: string): string {
  const path = stdout.trim()
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}
