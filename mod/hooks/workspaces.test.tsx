import { expect, test } from 'claude-code/testing'
import { cloudService, findHubs, findWorkspaces, infoLines, originUrl, pickedPath, remoteLine, type RunAibos } from './workspaces'

// Beispielausgabe in der Form von `aibos --workspaces --json` (AIBOS 0.8.0, 2026-12-10), Pfade gekürzt,
// ergänzt um die Art netz und die Zustände missing und unbound (Spec 02, Tests des Pakets).
const WORKSPACES = JSON.stringify([
  { path: '/Users/u/Drive/Geteilte Ablagen/§AIbex', name: '§AIbex', version: '0.7.3', kind: 'cloud', state: 'ok' },
  { path: '/Users/u/Workspace/§AIBOS', name: '§AIBOS', version: '0.8.0', kind: 'aibos', state: 'ok' },
  { path: '/Users/u/Workspace/§Codex', name: '§Codex', version: '0.8.0', kind: 'lokal', state: 'ok' },
  { path: '/Volumes/nas/§Team', name: '§Team', version: '0.8.0', kind: 'netz', state: 'ok' },
  { path: '/tmp/s/§ProbeFehlt', name: '§ProbeFehlt', version: '0.8.0', kind: 'lokal', state: 'missing' },
  { path: '/tmp/s/§ProbeLose', name: '§ProbeLose', version: null, kind: 'lokal', state: 'unbound' },
])

// Beispielausgabe in der Form von `aibos --hubs --json` (AIBOS 0.8.0), ergänzt um einen verdeckten Hub.
const HUBS = JSON.stringify([
  { name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'vault', shadowed: false },
  { name: 'aibex-aibos', url: 'https://github.com/alt', origin: 'home', shadowed: true },
])

const ok = (stdout: string): RunAibos => async () => ({ exitCode: 0, stdout, stderr: '' })

test('Workspaces: alle Einträge in der Reihenfolge der Liste, mit Art, Stand und Version', async () => {
  const r = await findWorkspaces(ok(WORKSPACES))
  expect(r.error).toBeUndefined()
  expect(r.workspaces).toEqual([
    { name: '§AIbex', root: '/Users/u/Drive/Geteilte Ablagen/§AIbex', kind: 'cloud', state: 'ok', version: '0.7.3' },
    { name: '§AIBOS', root: '/Users/u/Workspace/§AIBOS', kind: 'aibos', state: 'ok', version: '0.8.0' },
    { name: '§Codex', root: '/Users/u/Workspace/§Codex', kind: 'lokal', state: 'ok', version: '0.8.0' },
    { name: '§Team', root: '/Volumes/nas/§Team', kind: 'netz', state: 'ok', version: '0.8.0' },
    { name: '§ProbeFehlt', root: '/tmp/s/§ProbeFehlt', kind: 'lokal', state: 'missing', version: '0.8.0' },
    { name: '§ProbeLose', root: '/tmp/s/§ProbeLose', kind: 'lokal', state: 'unbound' },
  ])
})

test('Aufrufe mit --json', async () => {
  const calls: string[][] = []
  const run: RunAibos = async a => { calls.push(a); return { exitCode: 0, stdout: '[]', stderr: '' } }
  await findWorkspaces(run)
  await findHubs(run)
  expect(calls).toEqual([['--workspaces', '--json'], ['--hubs', '--json']])
})

test('leere Workspace-Liste: keine Einträge, kein Hinweis', async () => {
  expect(await findWorkspaces(ok('[]'))).toEqual({ workspaces: [] })
})

test('Hubs: Name, URL, Herkunft, verdeckt', async () => {
  const r = await findHubs(ok(HUBS))
  expect(r).toEqual({
    hubs: [
      { name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'vault', shadowed: false },
      { name: 'aibex-aibos', url: 'https://github.com/alt', origin: 'home', shadowed: true },
    ],
  })
})

test('Fehlerfälle werden zum Hinweis (Spec 02, Fehlerfälle; F74)', async () => {
  expect(await findHubs(async () => ({ exitCode: 1, stdout: '', stderr: 'x' })))
    .toEqual({ hubs: [], error: 'aibos --hubs --json gescheitert (Exit 1)' })
  expect(await findWorkspaces(async () => { throw new Error('ENOENT') }))
    .toEqual({ workspaces: [], error: 'aibos --workspaces --json nicht aufrufbar (ENOENT)' })
  expect(await findWorkspaces(ok('=> 6 vaults\n')))
    .toEqual({ workspaces: [], error: 'Ausgabe von aibos --workspaces --json nicht lesbar (kein JSON)' })
  expect(await findHubs(ok('{"name": "x"}')))
    .toEqual({ hubs: [], error: 'Ausgabe von aibos --hubs --json nicht lesbar (keine Liste)' })
  expect(await findWorkspaces(ok('[{"name": "§X"}]')))
    .toEqual({ workspaces: [], error: 'Ausgabe von aibos --workspaces --json nicht lesbar (Eintrag ohne Pflichtfeld)' })
})

// Info zu einem Workspace (Spec 02, Menüs der Workspaces; Memo 54).

test('cloudService: Dienst und Konto aus dem Pfad', () => {
  expect(cloudService('/U/Library/CloudStorage/GoogleDrive-a@b.c/Geteilte Ablagen/§X', '/U')).toBe('Google Drive (a@b.c)')
  expect(cloudService('/U/Library/CloudStorage/OneDrive-Personal/§X', '/U')).toBe('OneDrive (Personal)')
  expect(cloudService('/U/Library/CloudStorage/Dropbox/§X', '/U')).toBe('Dropbox')
  expect(cloudService('/U/Library/Mobile Documents/com~apple~CloudDocs/§X', '/U')).toBe('iCloud Drive')
  expect(cloudService('/U/Dropbox/§X', '/U')).toBe('Dropbox')
  expect(cloudService('/U/Workspace/§X', '/U')).toBe(undefined)
})

test('originUrl und remoteLine: GitHub kurz, anderer Host mit URL ohne Anmeldedaten', () => {
  const config = '[core]\n\turl = nein\n[remote "upstream"]\n\turl = https://example.org/u.git\n[remote "origin"]\n\turl = git@github.com:aibex-aibos/AIBOS.git\n'
  expect(originUrl(config)).toBe('git@github.com:aibex-aibos/AIBOS.git')
  expect(originUrl('[core]\n\tbare = false\n')).toBe(undefined)
  expect(remoteLine('git@github.com:aibex-aibos/AIBOS.git')).toBe('GitHub: github.com/aibex-aibos/AIBOS')
  expect(remoteLine('https://github.com/aibex-aibos/AIBOS')).toBe('GitHub: github.com/aibex-aibos/AIBOS')
  expect(remoteLine('https://user:token@git.example.org/team/repo.git')).toBe('Remote: https://git.example.org/team/repo.git')
})

test('infoLines: lokal ohne Version, unbound, ohne Remote', () => {
  const w = { name: '§L', root: '/U/§L', kind: 'lokal', state: 'unbound' } as any
  expect(infoLines(w, '/U', null, 'nicht gebunden')).toEqual(['Pfad: /U/§L', 'Art: lokal', 'Version: ohne Version · nicht gebunden'])
})

test('pickedPath: Pfad aus choose folder ohne Zeilenende und ohne / am Schluss (Memo 61)', () => {
  expect(pickedPath('/Users/a/§Vault/\n')).toBe('/Users/a/§Vault')
  expect(pickedPath('/Users/a/Meine Ablage/§X/')).toBe('/Users/a/Meine Ablage/§X')
  expect(pickedPath('/\n')).toBe('/')
  expect(pickedPath('')).toBe('')
})
