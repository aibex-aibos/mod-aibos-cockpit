import { expect, test } from 'claude-code/testing'
import { findWorkspaces, parseVaults, type Exists, type RunAibos } from './workspaces'

// Beispielausgabe in der Form von `aibos --vaults` (AIBOS 0.7.3, 2026-12-06), Pfade gekürzt.
const OUT = `=> 6 vaults
   aibos 0.7.3  /Users/u/Drive/Geteilte Ablagen/§AIbex  (session, workers)
   none         /Users/u/Drive/Meine Ablage/§Obsidian  (above)
   aibos 0.7.3  /Users/u/Workspace/§AIBOS  (session, repo, workers, beside)
   aibos 0.7.0  /Users/u/Workspace/§Codex  (session, workers, beside)
   none         /Users/u/Workspace/§Ohne Klammer
   missing      /tmp/scratchpad/§Probe-Remove  (session)
`

const ok = (stdout: string): RunAibos => async () => ({ exitCode: 0, stdout, stderr: '' })
const having = (...paths: string[]): Exists => async p => paths.includes(p)

test('Ausgabe lesen: Status und Pfad, auch mit Leerzeichen und ohne Klammer', async () => {
  expect(parseVaults(OUT)).toEqual([
    { status: 'aibos 0.7.3', root: '/Users/u/Drive/Geteilte Ablagen/§AIbex' },
    { status: 'none', root: '/Users/u/Drive/Meine Ablage/§Obsidian' },
    { status: 'aibos 0.7.3', root: '/Users/u/Workspace/§AIBOS' },
    { status: 'aibos 0.7.0', root: '/Users/u/Workspace/§Codex' },
    { status: 'none', root: '/Users/u/Workspace/§Ohne Klammer' },
    { status: 'missing', root: '/tmp/scratchpad/§Probe-Remove' },
  ])
})

test('nur Vaults ohne missing und mit workspace.yaml (F12)', async () => {
  const r = await findWorkspaces(ok(OUT), having(
    '/Users/u/Workspace/§AIBOS/.aibos/workspace.yaml',
    '/Users/u/Workspace/§Ohne Klammer/.aibos/workspace.yaml',
    '/tmp/scratchpad/§Probe-Remove/.aibos/workspace.yaml',
  ))
  expect(r.error).toBeUndefined()
  expect(r.workspaces).toEqual([
    { name: '§AIBOS', root: '/Users/u/Workspace/§AIBOS' },
    { name: '§Ohne Klammer', root: '/Users/u/Workspace/§Ohne Klammer' },
  ])
})

test('Aufruf mit --vaults', async () => {
  let args: string[] = []
  await findWorkspaces(async a => { args = a; return { exitCode: 0, stdout: '=> 0 vaults\n', stderr: '' } }, having())
  expect(args).toEqual(['--vaults'])
})

test('keine Workspaces: leere Liste ohne Hinweis', async () => {
  const r = await findWorkspaces(ok('=> 0 vaults\n'), having())
  expect(r).toEqual({ workspaces: [] })
})

test('Fehlerfälle werden zum Hinweis (F5)', async () => {
  const failed = await findWorkspaces(async () => ({ exitCode: 2, stdout: '', stderr: 'x' }), having())
  expect(failed).toEqual({ workspaces: [], error: 'aibos --vaults gescheitert (Exit 2)' })

  const thrown = await findWorkspaces(async () => { throw new Error('ENOENT') }, having())
  expect(thrown).toEqual({ workspaces: [], error: 'aibos --vaults nicht aufrufbar (ENOENT)' })

  const garbled = await findWorkspaces(ok('irgendwas\n'), having())
  expect(garbled).toEqual({ workspaces: [], error: 'Ausgabe von aibos --vaults nicht lesbar (Kopfzeile fehlt)' })
})
