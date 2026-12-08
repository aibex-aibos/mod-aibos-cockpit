import { expect, test } from 'claude-code/testing'
import { closing, projectOf, readLevel, viewText, type KindOf, type ListDir } from './tree'

// Baum (Spec 01, Baum): Filter, Reihenfolge, Projekt, Schublade, Git-Repo, Fehler.

const LIST: ListDir = async path => {
  if (path !== '/w') throw new Error(`list ${path} failed: EACCES`)
  return [
    { name: 'zeta.md', kind: 'file' },
    { name: '.git', kind: 'dir' },
    { name: '@Secret', kind: 'dir' },
    { name: '.DS_Store', kind: 'file' },
    { name: 'Beta', kind: 'dir' },
    { name: '@Memo', kind: 'dir' },
    { name: 'alpha', kind: 'dir' },
    { name: 'Alpha.md', kind: 'file' },
    { name: 'link', kind: 'other' },
  ]
}
const KINDS: Record<string, 'file' | 'dir' | 'other'> = {
  '/w/Beta/@': 'dir',
  '/w/Beta/.git': 'dir',
  '/w/alpha/.git': 'file',
  '/w/alpha/@': 'file',
}
const KIND: KindOf = async p => KINDS[p] ?? null

test('Ebene: Ordner vor Dateien, alphabetisch, ausgeblendet . und @Secret', async () => {
  const level = await readLevel('/w', LIST, KIND)
  expect(level.error).toBeUndefined()
  expect(level.entries.map(e => e.name)).toEqual(['@Memo', 'alpha', 'Beta', 'Alpha.md', 'link', 'zeta.md'])
})

test('Ebene: Projekt nur mit Ordner @, Git-Repo mit .git als Ordner oder Datei', async () => {
  const level = await readLevel('/w', LIST, KIND)
  const by = (name: string) => level.entries.find(e => e.name === name)
  expect(by('Beta')).toEqual({ name: 'Beta', path: '/w/Beta', isDir: true, isProject: true, isGit: true })
  expect(by('alpha')?.isProject).toBe(false)
  expect(by('alpha')?.isGit).toBe(true)
  expect(by('@Memo')?.isGit).toBe(false)
  expect(by('link')?.isDir).toBe(false)
})

test('Ebene: nicht lesbar gibt einen Hinweis statt eines Fehlers', async () => {
  const level = await readLevel('/x', LIST, KIND)
  expect(level.entries).toEqual([])
  expect(level.error).toBe('nicht lesbar (list /x failed: EACCES)')
})

test('Zuklappen nimmt alles darunter mit, nicht aber Geschwister mit gleichem Anfang', async () => {
  const open = { '/w': true, '/w/a': true, '/w/a/b': true, '/w/ab': true }
  expect(closing(open, '/w/a').sort()).toEqual(['/w/a', '/w/a/b'])
})

test('Ansicht: Markdown wie es ist, anderes im Codeblock mit längerem Zaun, Hinweis beim Kürzen', async () => {
  expect(viewText('/a/x.md', '# T', false)).toBe('# T')
  expect(viewText('/a/x.ts', 'a ``` b', false)).toBe('````\na ``` b\n````')
  expect(viewText('/a/x.md', '# T', true)).toBe('# T\n\n*… gekürzt: nur der Anfang der Datei*')
})

test('projectOf: erster Ordner mit @/ aufwärts, sonst nichts', async () => {
  const kindOf: KindOf = async p => (p === '/v/P/@' ? 'dir' : p === '/v/Q/@' ? 'file' : null)
  expect(await projectOf('/v/P/sub/tief', kindOf)).toBe('/v/P')
  expect(await projectOf('/v/P/', kindOf)).toBe('/v/P')
  expect(await projectOf('/v/Q/x', kindOf)).toBeUndefined()
})
