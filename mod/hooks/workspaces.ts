// Suche nach Workspaces für das AIBOS Cockpit (Spec 01: Workspaces; Memo 07, F12).
// In 0.1 gelten als Workspaces die Vaults aus `aibos --vaults` ohne `missing`,
// deren Ordner eine `.aibos/workspace.yaml` hat. Reine Funktionen: Aufruf und
// Prüfung kommen von außen (in der Mod $.process.run und $.fs.stat).

export type RunResult = { exitCode: number; stdout: string; stderr: string }
/** Ruft `aibos` mit den Argumenten auf. */
export type RunAibos = (args: string[]) => Promise<RunResult>
/** Gibt an, ob die Datei da ist; wirft nie. */
export type Exists = (path: string) => Promise<boolean>

export type Vault = { status: string; root: string }
export type Workspace = { name: string; root: string }

const LINE = /^\s+(aibos \S+|none|missing)\s+(\/.*?)(?: {2}\(([^)]*)\))?\s*$/

/** Liest die Ausgabe von `aibos --vaults` (AIBOS 0.7.3); wirft, wenn die Kopfzeile fehlt. */
export function parseVaults(stdout: string): Vault[] {
  const lines = stdout.split('\n')
  if (!lines.some(l => /^=> \d+ vaults?\b/.test(l))) throw new Error('Kopfzeile fehlt')
  const out: Vault[] = []
  for (const l of lines) {
    const m = LINE.exec(l)
    const status = m?.[1]
    const root = m?.[2]
    if (status !== undefined && root !== undefined) out.push({ status, root })
  }
  return out
}

function baseName(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path
}

/** Workspaces in der Reihenfolge der Ausgabe von `aibos --vaults`. */
export async function findWorkspaces(run: RunAibos, exists: Exists): Promise<{ workspaces: Workspace[]; error?: string }> {
  let res: RunResult
  try {
    res = await run(['--vaults'])
  } catch (err) {
    return { workspaces: [], error: `aibos --vaults nicht aufrufbar (${err instanceof Error ? err.message : String(err)})` }
  }
  if (res.exitCode !== 0) {
    return { workspaces: [], error: `aibos --vaults gescheitert (Exit ${res.exitCode})` }
  }
  let vaults: Vault[]
  try {
    vaults = parseVaults(res.stdout)
  } catch (err) {
    return { workspaces: [], error: `Ausgabe von aibos --vaults nicht lesbar (${err instanceof Error ? err.message : String(err)})` }
  }
  const workspaces: Workspace[] = []
  for (const v of vaults) {
    if (v.status === 'missing') continue
    if (await exists(`${v.root}/.aibos/workspace.yaml`)) workspaces.push({ name: baseName(v.root), root: v.root })
  }
  return { workspaces }
}
