import { expect, test } from 'claude-code/testing'
import { parseYaml, readData, type ReadText } from './data'

// Beispieldateien in der Form der echten Dateien von AIBOS 0.7.3 (Vault §AIBOS, 2026-12-06).

const ROOT_CONFIG = `aibos: 0.7.3
packages:
  assistant-anja: "~=0.8.0"
  skill-memo: "~=6.0"
assistant: anja
hubs:
  - aibex-aibos
  - probe-hub: https://example.org/probe-hub
`

const ROOT_LOCK = `# von aibos geschrieben
schema: 1
packages:
  assistant-anja:
    version: 0.8.0
    hub: aibex-aibos
    repo: "https://github.com/aibex-aibos/assistant-anja"
    tag: v0.8.0
    commit: abc123
    requested: "~=0.8.0"
  knowledge-guided-dialog:
    version: 0.3.0
    hub: aibex-aibos
    required_by: [assistant-anja]
`

const MODULE_CONFIG = `assistant: gaertner # eigener Assistent
`

const MODULE_LOCK = `schema: 1
packages:
  mod-aibos-cockpit:
    version: 0.1.0-rc1
    from: /tmp/klon
`

const HOME_CONFIG = `hosts: [claude-code]
hubs:
  - aibex-aibos: https://github.com/other-place
  - home-hub
`

function reader(files: Record<string, string>): ReadText {
  return async path => files[path] ?? null
}

const FILES = {
  '/v/.aibos/config.yaml': ROOT_CONFIG,
  '/v/.aibos/lock.yaml': ROOT_LOCK,
  '/v/M/.aibos/config.yaml': MODULE_CONFIG,
  '/v/M/.aibos/lock.yaml': MODULE_LOCK,
  '/h/.aibos/config.yaml': HOME_CONFIG,
}

test('YAML: Abschnitte, Listen, Anführungszeichen, Kommentare', async () => {
  const y = parseYaml(ROOT_LOCK)
  expect(y.schema).toBe(1)
  const anja = (y.packages as any)['assistant-anja']
  expect(anja.version).toBe('0.8.0')
  expect(anja.repo).toBe('https://github.com/aibex-aibos/assistant-anja')
  expect((y.packages as any)['knowledge-guided-dialog'].required_by).toEqual(['assistant-anja'])
  expect(parseYaml(HOME_CONFIG).hosts).toEqual(['claude-code'])
  expect(parseYaml(ROOT_CONFIG).hubs).toEqual(['aibex-aibos', { 'probe-hub': 'https://example.org/probe-hub' }])
  expect(parseYaml(MODULE_CONFIG).assistant).toBe('gaertner')
  expect(parseYaml('a: "x # kein Kommentar"').a).toBe('x # kein Kommentar')
  expect(parseYaml('# nur Kommentar\n\n')).toEqual({})
})

test('YAML: ungültige Dateien werfen (F5)', async () => {
  expect(() => parseYaml('a: 1\n   b: 2')).toThrow()
  expect(() => parseYaml('a: "offen')).toThrow()
  expect(() => parseYaml('\ta: 1')).toThrow()
  expect(() => parseYaml('- eins\n- zwei')).toThrow()
  expect(() => parseYaml('nur text')).toThrow()
  expect(() => parseYaml('a: [1, 2')).toThrow()
})

test('Kette, Assistent, Pakete, Hubs und Einstellungen', async () => {
  const d = await readData('/v/M/MM/X', '/h', reader(FILES))
  expect(d.chain.map(c => c.dir)).toEqual(['/v/M', '/v'])
  expect(d.vaultRoot).toBe('/v')
  expect(d.assistant).toBe('gaertner')
  expect(d.packages).toEqual([
    { name: 'mod-aibos-cockpit', version: '0.1.0-rc1', source: 'from /tmp/klon', project: '/v/M' },
    { name: 'assistant-anja', version: '0.8.0', source: 'aibex-aibos', project: '/v' },
    { name: 'knowledge-guided-dialog', version: '0.3.0', source: 'aibex-aibos', project: '/v' },
  ])
  expect(d.hubs).toEqual([
    { name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'Vault' },
    { name: 'probe-hub', url: 'https://example.org/probe-hub', origin: 'Vault' },
    { name: 'home-hub', url: 'https://github.com/home-hub', origin: 'Home' },
  ])
  expect(d.settings.map(g => g.origin)).toEqual(['~', '/v', '/v/M'])
  expect(d.settings[1]?.settings).toEqual([
    { key: 'aibos', value: '0.7.3' },
    { key: 'packages', value: '{2}' },
    { key: 'assistant', value: 'anja' },
    { key: 'hubs', value: '[2]' },
  ])
  expect(d.hubsError).toBeUndefined()
  expect(d.packagesError).toBeUndefined()
})

test('ohne Hub-Liste gilt aibex-aibos (default)', async () => {
  const d = await readData('/v', '/leer', reader({ '/v/.aibos/config.yaml': 'aibos: 0.7.3\n' }))
  expect(d.hubs).toEqual([{ name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'default' }])
  expect(d.assistant).toBeUndefined()
  expect(d.packages).toEqual([])
  expect(d.settings.map(g => g.origin)).toEqual(['/v'])
})

test('ohne Vault-Root: Kette leer, kein Abbruch', async () => {
  const d = await readData('/x/y', '/h', reader({ '/h/.aibos/config.yaml': 'hosts: [claude-code]\n' }))
  expect(d.chain).toEqual([])
  expect(d.vaultRoot).toBeUndefined()
  expect(d.hubs[0]?.origin).toBe('default')
  expect(d.settings.map(g => g.origin)).toEqual(['~'])
})

test('ungültiges YAML wird zum Hinweis je Abschnitt (F5)', async () => {
  const d = await readData('/v/M', '/h', reader({
    ...FILES,
    '/v/M/.aibos/config.yaml': 'assistant: [kaputt',
    '/v/.aibos/lock.yaml': 'packages:\n  a: 1\n    b: 2',
  }))
  expect(d.chain.map(c => c.dir)).toEqual(['/v/M', '/v'])
  expect(d.chain[0]?.error).toContain('/v/M/.aibos/config.yaml nicht lesbar')
  const projekt = d.settings.find(g => g.origin === '/v/M')
  expect(projekt?.error).toContain('nicht lesbar')
  expect(projekt?.settings).toEqual([])
  expect(d.assistant).toBe('anja')
  expect(d.packagesError).toContain('/v/.aibos/lock.yaml nicht lesbar')
  expect(d.packages.map(p => p.name)).toEqual(['mod-aibos-cockpit'])
})

test('nicht lesbare Datei wird zum Hinweis', async () => {
  const read: ReadText = async path => {
    if (path === '/h/.aibos/config.yaml') throw new Error('EACCES')
    return (FILES as Record<string, string>)[path] ?? null
  }
  const d = await readData('/v', '/h', read)
  expect(d.settings[0]?.origin).toBe('~')
  expect(d.settings[0]?.error).toBe('/h/.aibos/config.yaml nicht lesbar')
  expect(d.hubs.map(h => h.origin)).toEqual(['Vault', 'Vault'])
})

test('aibex-aios gilt bis 0.8 als aibex-aibos', async () => {
  const d = await readData('/v', '/h', reader({
    '/v/.aibos/config.yaml': 'aibos: 0.7.3\nhubs:\n  - aibex-aios\n',
    '/v/.aibos/lock.yaml': 'packages:\n  skill-memo:\n    version: 6.1.0\n    hub: aibex-aios\n',
  }))
  expect(d.hubs).toEqual([{ name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'Vault' }])
  expect(d.packages[0]?.source).toBe('aibex-aibos')
})
