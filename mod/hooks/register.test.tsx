import { expect, mock, test } from 'claude-code/testing'

import type { Blueprint } from '../types'

// Zeitpunkte des Sammelns (Spec 01, Sammeln und Blaupause; Memo 16, Schritt 4).

const FILES: Record<string, string> = {
  '/v/.aibos/config.yaml': 'aibos: 0.7.3\nassistant: anja\n',
  '/v/.aibos/lock.yaml': 'schema: 1\npackages:\n  skill-memo:\n    version: 6.1.0\n    hub: aibex-aibos\n',
  '/h/.aibos/config.yaml': 'hosts: [claude-code]\n',
}

// Was die Mod zuletzt in die Blaupause schrieb; vor dem ersten Schreiben der Anfangswert.
const EMPTY: Blueprint = { hubs: [], workspaces: [], isSearched: false, isCollecting: false }
let written: Blueprint = EMPTY


// Ordner für den Baum: Name und Art je Eintrag.
const DIRS: Record<string, { name: string; kind: 'file' | 'dir' }[]> = {
  '/v': [
    { name: 'README.md', kind: 'file' },
    { name: '.aibos', kind: 'dir' },
    { name: '@Secret', kind: 'dir' },
    { name: '@Memo', kind: 'dir' },
    { name: 'P-Projekt', kind: 'dir' },
    { name: 'lose', kind: 'dir' },
    { name: '@Package', kind: 'dir' },
  ],
  '/v/@Package': [{ name: 'aios-installer', kind: 'dir' }],
  '/v/@Package/aios-installer': [],
  '/v/@Package/aios-installer/.git': [],
  '/v/P-Projekt': [{ name: 'notiz.md', kind: 'file' }],
  '/v/P-Projekt/@': [],
  '/v/P-Projekt/.git': [],
  '/v/@Memo': [],
  '/v/lose': [{ name: 'ein-sehr-langer-ordnername-damit-der-pfad-deutlich-laenger-als-vierundsechzig-zeichen-wird', kind: 'dir' }],
  '/v/lose/ein-sehr-langer-ordnername-damit-der-pfad-deutlich-laenger-als-vierundsechzig-zeichen-wird': [],
}

// Antworten von `aibos … --json` (AIBOS 0.8.0), je Aufruf.
const JSON_OUT: Record<string, string> = {
  '--workspaces --json': JSON.stringify([{ path: '/v', name: 'v', version: '0.8.0', kind: 'lokal', state: 'ok' }]),
  '--hubs --json': JSON.stringify([{ name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'default', shadowed: false }]),
}

function world(on: any, cwd = '/v') {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/h' })
  const calls: string[] = []
  written = EMPTY
  on('state.set', async (_: any, e: any, next: any) => {
    if (e.key === 'blueprint') written = e.value.value
    return next(e)
  })
  on('session.cwd', () => ({ value: cwd }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('session.measure', () => ({ changed: [] }))
  on('command.register', () => ({ value: { command: 'cockpit' } }))
  on('ui.status', () => ({ value: undefined }))
  on('prompt.fill', (_: any, e: any) => {
    calls.push(`fill ${e.text}`)
    return { isFilled: true }
  })
  const opened: string[] = []
  on('ui.open', (_: any, e: any) => {
    opened.push(`${e.id} ${e.title}`)
    return { value: { isPlaced: true } }
  })
  on('fs.read', (_: any, e: any) => {
    calls.push(`read ${e.path}`)
    const text = FILES[e.path]
    if (text === undefined) throw new Error(`read ${e.path} failed: ENOENT`)
    return { value: text }
  })
  on('fs.stat', (_: any, e: any) => {
    calls.push(`stat ${e.path}`)
    if (DIRS[e.path]) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } }
    if (FILES[e.path] === undefined) throw new Error(`stat ${e.path} failed: ENOENT`)
    return { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } }
  })
  on('fs.list', (_: any, e: any) => {
    calls.push(`list ${e.path}`)
    const entries = DIRS[e.path]
    if (!entries) throw new Error(`list ${e.path} failed: ENOENT`)
    return { value: entries.map(x => ({ ...x, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('process.run', (_: any, e: any) => {
    calls.push(`run ${e.argv.join(" ")} @ ${e.init?.cwd}`)
    return { value: { exitCode: 0, stdout: JSON_OUT[e.argv.slice(1).join(' ')] ?? '', stderr: '' } }
  })
  return { clock, calls, opened }
}

const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' } as any

test('Start: nichts im Start selbst, danach Sammeln mit Suche', async ($, on) => {
  const { clock, calls } = world(on)

  await $.session.start({ cwd: '/v', surface: 'desktop', isInteractive: true })
  expect(calls).toEqual([])

  await clock.settle()
  expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
  expect(calls).toContain('run /h/.aibos/bin/aibos --hubs --json @ /v')

  const b = written
  expect(b.isCollecting).toBe(false)
  expect(b.isSearched).toBe(true)
  expect(b.workspaces).toEqual([{ name: 'v', root: '/v', kind: 'lokal', state: 'ok', version: '0.8.0' }])
  expect(b.data?.assistant).toBe('anja')
  expect(b.data?.packages.map(p => `${p.name} ${p.version}`)).toEqual(['skill-memo 6.1.0'])
  expect(b.hubs.map(h => `${h.name} ${h.origin}`)).toEqual(['aibex-aibos default'])
})

test('Zugende: Sammeln ohne Suche, die Workspaces bleiben', async ($, on) => {
  const { clock, calls } = world(on)
  await $.session.start({ cwd: '/v', surface: 'desktop', isInteractive: true })
  await clock.settle()
  calls.length = 0

  await $.turn.complete(TURN)
  expect(calls).toEqual([])
  await clock.settle()
  expect(calls.some(c => c.startsWith('read /v/.aibos/config.yaml'))).toBe(true)
  expect(calls.some(c => c.startsWith('run '))).toBe(false)
  expect((written).workspaces.map(w => w.name)).toEqual(['v'])
  expect((written).hubs.map(h => h.name)).toEqual(['aibex-aibos'])
})

test('Zugende eines Subagenten sammelt nicht', async ($, on) => {
  const { clock, calls } = world(on)
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  await clock.settle()
  expect(calls).toEqual([])
})

// Leiste (Spec 01, Leiste; Memo 16, Schritt 5; F7, F5, F30).

const PANE_PROPS = {
  plugin: 'aibos-cockpit',
  component: 'Pane',
  requestId: 'aibos-cockpit',
  props: {
    title: 'AIBOS Cockpit',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

async function started($: any, on: any) {
  const w = world(on)
  await $.session.start({ cwd: '/v', surface: 'desktop', isInteractive: true })
  await w.clock.settle()
  return w
}

test('Leiste: Reihenfolge nach Spec 02, beim Start nur Projekt aufgeklappt (Memo 60)', async ($, on) => {
  await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  const titles: string[] = []
  const chevrons: string[] = []
  for (const id of ['toolkit', 'einstellungen', 'hubs', 'monitor', 'kommando', 'workspaces', 'projekt']) {
    titles.push(String((await ui.find({ key: `toggle-${id}` }))?.text ?? ''))
    chevrons.push(String((await ui.find({ key: `chevron-${id}` }))?.text ?? ''))
  }
  expect(titles).toEqual([
    '🧩 Toolkit (2)',
    '⚙️ Einstellungen (2)',
    '🌐 Hubs (1)',
    '📊 Monitor',
    '▶️ Kommando',
    '🏵️ Workspaces (1)',
    '🗂️ Projekt',
  ])
  expect(chevrons).toEqual(['⏵\uFE0E', '⏵\uFE0E', '⏵\uFE0E', '⏵\uFE0E', '⏵\uFE0E', '⏵\uFE0E', '⏷\uFE0E'])
  expect(await ui.find({ key: 'group-Skills' })).toBeFalsy()
  await ui.press({ key: 'toggle-toolkit' })
  expect(String((await ui.find({ key: 'group-Skills' }))?.text)).toBe('⏷\uFE0E 🛠️ Skills (1)')
  expect(await ui.find({ type: 'Text', text: /^memo 6\.1\.0$/ })).toBeTruthy()
  expect(String((await ui.find({ key: 'group-Assistenten' }))?.text)).toBe('⏷\uFE0E 👤 Assistenten (1)')
  expect(await ui.find({ type: 'Text', text: /^anja · aktiv$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^v \/v$/ })).toBeFalsy()
  await ui.unmount()
})

test('Leiste: Klappen zeigt die Workspaces, Zeichnen ruft weder $.fs noch $.process (F30)', async ($, on) => {
  const { calls } = await started($, on)
  calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'chevron-workspaces' })
  expect(String((await ui.find({ key: 'chevron-workspaces' }))?.text)).toBe('⏷\uFE0E')
  expect(await ui.find({ type: 'Text', text: /\/v/ })).toBeTruthy()
  await ui.press({ key: 'toggle-hubs' })
  expect(String((await ui.find({ key: 'chevron-hubs' }))?.text)).toBe('⏷\uFE0E')
  expect(calls).toEqual([])
  await ui.unmount()
})

test('Leiste: ↻ sammelt neu, mit Suche', async ($, on) => {
  const { calls, clock } = await started($, on)
  calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
  await ui.unmount()
})

test('Leiste: Hinweis im Abschnitt, die anderen bleiben (F5)', async ($, on) => {
  FILES['/v/.aibos/lock.yaml'] = 'packages:\n  a: 1\n    b: 2'
  try {
    await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'toggle-toolkit' })
    expect(await ui.find({ type: 'Text', text: /lock\.yaml nicht lesbar/ })).toBeTruthy()
    expect(String((await ui.find({ key: 'toggle-hubs' }))?.text)).toBe('🌐 Hubs (1)')
    await ui.unmount()
  } finally {
    FILES['/v/.aibos/lock.yaml'] = 'schema: 1\npackages:\n  skill-memo:\n    version: 6.1.0\n    hub: aibex-aibos\n'
  }
})

test('Kommando: Seiten-Chat trägt /btw ins Eingabefeld ein, ohne abzuschicken (Memo 50)', async ($, on) => {
  const { calls } = await started($, on)
  calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  expect(await ui.find({ key: 'side-chat' })).toBeFalsy()
  await ui.press({ key: 'toggle-kommando' })
  expect(String((await ui.find({ key: 'side-chat' }))?.text)).toBe('Seiten-Chat')
  await ui.press({ key: 'side-chat' })
  expect(calls).toEqual(['fill /btw '])
  await ui.unmount()
})

test('Workspaces: Zeichen der Art, Zustände gedimmt, fehlender nicht aufklappbar, Karte mit Version und Pfad', async ($, on) => {
  const before = JSON_OUT['--workspaces --json']
  JSON_OUT['--workspaces --json'] = JSON.stringify([
    { path: '/v', name: 'v', version: '0.8.0', kind: 'aibos', state: 'ok' },
    { path: '/c', name: '§Cloud', version: '0.7.3', kind: 'cloud', state: 'ok' },
    { path: '/n', name: '§Netz', version: '0.8.0', kind: 'netz', state: 'ok' },
    { path: '/f', name: '§Fehlt', version: '0.8.0', kind: 'lokal', state: 'missing' },
    { path: '/l', name: '§Lose', version: null, kind: 'lokal', state: 'unbound' },
  ])
  try {
    const { calls } = await started($, on)
    calls.length = 0
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'chevron-workspaces' })
    expect(String((await ui.find({ key: 'toggle-workspaces' }))?.text)).toBe('🏵️ Workspaces (5)')
    expect(String((await ui.find({ key: 'dir:/v' }))?.text)).toContain('v ⚜️')
    expect(String((await ui.find({ key: 'dir:/c' }))?.text)).toContain('§Cloud ☁️')
    expect(String((await ui.find({ key: 'dir:/n' }))?.text)).toContain('§Netz 📡')
    expect(await ui.find({ key: 'dir:/f' })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /§Fehlt 💻 · fehlt/ })).toBeTruthy()
    expect(String((await ui.find({ key: 'dir:/l' }))?.text)).toContain('§Lose 💻 · nicht gebunden')
    expect(await ui.find({ type: 'Text', text: /^AIBOS 0\.7\.3 · \/c$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^ohne Version · \/l$/ })).toBeTruthy()
    await ui.press({ key: 'dir:/l' })
    expect(calls).toEqual(['list /l'])
    await ui.unmount()
  } finally {
    JSON_OUT['--workspaces --json'] = before ?? ''
  }
})

test('Workspaces: fehlt ein aufgeklappter Workspace später, liest ↻ nichts mehr darunter (F73, B80)', async ($, on) => {
  const before = JSON_OUT['--workspaces --json']
  const ws = (state: string) => JSON.stringify([
    { path: '/v', name: 'v', version: '0.8.0', kind: 'lokal', state: 'ok' },
    { path: '/v/lose', name: 'lose', version: '0.8.0', kind: 'lokal', state },
  ])
  JSON_OUT['--workspaces --json'] = ws('ok')
  try {
    const { calls, clock } = await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'chevron-workspaces' })
    await ui.press({ key: 'dir:/v/lose' })
    await clock.settle()
    expect(calls).toContain('list /v/lose')
    JSON_OUT['--workspaces --json'] = ws('missing')
    calls.length = 0
    await ui.press({ key: 'refresh' })
    await clock.settle()
    expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
    expect(calls.filter(c => c.startsWith('list /v/lose'))).toEqual([])
    await ui.unmount()
  } finally {
    JSON_OUT['--workspaces --json'] = before ?? ''
  }
})

test('Workspaces: leere Liste zeigt den Hinweis auf --scan (F71)', async ($, on) => {
  const before = JSON_OUT['--workspaces --json']
  JSON_OUT['--workspaces --json'] = '[]'
  try {
    await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'chevron-workspaces' })
    expect(await ui.find({ type: 'Text', text: 'Keine Workspaces in der Liste. Suchen mit: aibos --workspaces --scan' })).toBeTruthy()
    await ui.unmount()
  } finally {
    JSON_OUT['--workspaces --json'] = before ?? ''
  }
})

test('Hubs: Name als Link, verdeckter gedimmt, Karte mit Herkunft und URL (F69)', async ($, on) => {
  const before = JSON_OUT['--hubs --json']
  JSON_OUT['--hubs --json'] = JSON.stringify([
    { name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'vault', shadowed: false },
    { name: 'aibex-aibos', url: 'https://github.com/alt', origin: 'home', shadowed: true },
  ])
  try {
    await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    expect(String((await ui.find({ key: 'toggle-hubs' }))?.text)).toBe('🌐 Hubs (2)')
    await ui.press({ key: 'toggle-hubs' })
    expect(await ui.find({ type: 'Link', text: 'aibex-aibos' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'verdeckt' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'vault · https://github.com/aibex-aibos' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'home · https://github.com/alt' })).toBeTruthy()
    await ui.unmount()
  } finally {
    JSON_OUT['--hubs --json'] = before ?? ''
  }
})

test('Leiste: nur in der Desktop-App', async ($, on) => {
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'terminal' })
  expect(await ui.find({ key: 'toggle-hubs' })).toBeFalsy()
  await ui.unmount()
})

// Baum (Spec 01, Baum; Schritt 6).

async function openTree($: any, on: any) {
  const w = await started($, on)
  w.calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'chevron-workspaces' })
  await ui.press({ key: 'dir:/v' })
  await w.clock.settle()
  return { ...w, ui }
}

test('Baum: Workspace aufklappen liest eine Ebene, mit Symbolen und ohne Verborgenes', async ($, on) => {
  const { ui, calls, clock } = await openTree($, on)
  expect(calls).toContain('list /v')
  expect(calls.filter(c => c.startsWith('list ')).length).toBe(1)
  expect(String((await ui.find({ key: 'dir:/v/@Memo' }))?.text)).toBe('⏵\uFE0E 🗄️ @Memo')
  expect(String((await ui.find({ key: 'dir:/v/P-Projekt' }))?.text)).toBe('⏵\uFE0E 🗂️ P-Projekt ⚜️')
  expect(String((await ui.find({ key: 'dir:/v/lose' }))?.text)).toBe('⏵\uFE0E 📁 lose')
  await ui.press({ key: 'dir:/v/@Package' })
  await clock.settle()
  expect(String((await ui.find({ key: 'dir:/v/@Package/aios-installer' }))?.text)).toBe('⏵\uFE0E 🎁 aios-installer ⚜️')
  expect(await ui.find({ key: 'file:/v/README.md' })).toBeTruthy()
  expect(await ui.find({ key: 'dir:/v/@Secret' })).toBeFalsy()
  expect(await ui.find({ key: 'dir:/v/.aibos' })).toBeFalsy()
  await ui.unmount()
})

test('Baum: Unterordner aufklappen, Zuklappen nimmt ihn mit', async ($, on) => {
  const { ui, clock } = await openTree($, on)
  await ui.press({ key: 'dir:/v/P-Projekt' })
  await clock.settle()
  expect(await ui.find({ key: 'file:/v/P-Projekt/notiz.md' })).toBeTruthy()
  await ui.press({ key: 'dir:/v' })
  expect(await ui.find({ key: 'dir:/v/P-Projekt' })).toBeFalsy()
  await ui.press({ key: 'dir:/v' })
  await clock.settle()
  expect(String((await ui.find({ key: 'dir:/v/P-Projekt' }))?.text)).toBe('⏵\uFE0E 🗂️ P-Projekt ⚜️')
  await ui.unmount()
})

test('Baum: Zugende liest die aufgeklappten Ebenen neu, Zeichnen liest nichts', async ($, on) => {
  const { ui, clock, calls } = await openTree($, on)
  calls.length = 0
  await ui.press({ key: 'toggle-hubs' })
  expect(calls).toEqual([])
  await $.turn.complete(TURN)
  await clock.settle()
  expect(calls).toContain('list /v')
  expect(calls.some(c => c.startsWith('run '))).toBe(false)
  await ui.unmount()
})

test('Ansicht: Klick auf eine Datei zeigt sie nur lesend im eigenen Pane, ohne Rückfrage', async ($, on) => {
  FILES['/v/README.md'] = '# Hallo\n'
  try {
    const { ui, clock, calls, opened } = await openTree($, on)
    calls.length = 0
    await ui.press({ key: 'file:/v/README.md' })
    await clock.settle()
    expect(opened).toContain('aibos-cockpit-file README.md')
    expect(calls).toEqual(['stat /v/README.md', 'read /v/README.md'])
    const view = await $.ui.mount({ ...PANE_PROPS, requestId: 'aibos-cockpit-file', surface: 'desktop' })
    expect(await view.find({ type: 'Markdown', text: '# Hallo\n' })).toBeTruthy()
    await view.unmount()
    await ui.unmount()
  } finally {
    delete FILES['/v/README.md']
  }
})

test('Menü: ⋯ am Ordner, „Session starten“ schreibt den Auftrag ins Eingabefeld', async ($, on) => {
  const { ui, calls } = await openTree($, on)
  expect(await ui.find({ key: 'start:/v/P-Projekt' })).toBeFalsy()
  await ui.press({ key: 'menu:/v/P-Projekt' })
  expect(await ui.find({ key: 'start:/v/P-Projekt' })).toBeTruthy()
  calls.length = 0
  await ui.press({ key: 'start:/v/P-Projekt' })
  expect(calls).toEqual(['fill Starte eine Session in /v/P-Projekt'])
  expect(await ui.find({ key: 'start:/v/P-Projekt' })).toBeFalsy()
  await ui.unmount()
})

test('Baum: lange Pfade zeichnen (scope höchstens 64 Zeichen)', async ($, on) => {
  const { ui, clock } = await openTree($, on)
  await ui.press({ key: 'dir:/v/lose' })
  await clock.settle()
  const long = '/v/lose/ein-sehr-langer-ordnername-damit-der-pfad-deutlich-laenger-als-vierundsechzig-zeichen-wird'
  expect(await ui.find({ key: `dir:${long}` })).toBeTruthy()
  await ui.press({ key: `menu:${long}` })
  expect(await ui.find({ key: `start:${long}` })).toBeTruthy()
  await ui.unmount()
})

test('Menü: Karte steht zuletzt im Baum, unter ihrer Zeile; jeder andere Klick schließt sie', async ($, on) => {
  const { ui, clock } = await openTree($, on)
  await ui.press({ key: 'menu:/v/P-Projekt' })
  expect(await ui.find({ key: 'start:/v/P-Projekt' })).toBeTruthy()
  await ui.press({ key: 'dir:/v/lose' })
  await clock.settle()
  expect(await ui.find({ key: 'start:/v/P-Projekt' })).toBeFalsy()
  await ui.press({ key: 'menu:/v/lose' })
  expect(await ui.find({ key: 'start:/v/lose' })).toBeTruthy()
  await ui.press({ key: 'toggle-hubs' })
  expect(await ui.find({ key: 'start:/v/lose' })).toBeFalsy()
  await ui.unmount()
})

test('Menü: oben im Fenster unter der Zeile, unten darüber', async ($, on) => {
  const { clock } = await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'chevron-workspaces' })
  await ui.press({ key: 'dir:/v' })
  await clock.settle()
  await ui.press({ key: 'menu:/v/lose' })
  const below = await ui.find({ key: 'start:/v/lose' })
  expect(below).toBeTruthy()
  await ui.unmount()
  const low = await $.ui.mount({ ...PANE_PROPS, props: { ...PANE_PROPS.props, scroll: { offset: 0, bodyRows: 10 } }, surface: 'desktop' })
  expect(await low.find({ key: 'start:/v/lose' })).toBeTruthy()
  await low.unmount()
})

test('Menü: Klick daneben (Fläche über dem Baum) schließt es', async ($, on) => {
  const { ui } = await openTree($, on)
  await ui.press({ key: 'menu:/v/lose' })
  expect(await ui.find({ key: 'shut-0' })).toBeTruthy()
  await ui.press({ key: 'shut-3' })
  expect(await ui.find({ key: 'start:/v/lose' })).toBeFalsy()
  expect(await ui.find({ key: 'shut-0' })).toBeFalsy()
  await ui.unmount()
})

test('Toolkit: Gruppen klappen einzeln', async ($, on) => {
  await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'toggle-toolkit' })
  await ui.press({ key: 'group-Skills' })
  expect(String((await ui.find({ key: 'group-Skills' }))?.text)).toBe('⏵︎ 🛠️ Skills (1)')
  expect(await ui.find({ type: 'Text', text: /^memo 6\.1\.0$/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /^anja · aktiv$/ })).toBeTruthy()
  await ui.press({ key: 'group-Skills' })
  expect(await ui.find({ type: 'Text', text: /^memo 6\.1\.0$/ })).toBeTruthy()
  await ui.unmount()
})

test('Projekt: das Projekt der Session als Baum, beim ersten Fund aufgeklappt, eigene Schlüssel', async ($, on) => {
  const { clock, opened } = world(on, '/v/P-Projekt')
  await $.session.start({ cwd: '/v/P-Projekt', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(written.project).toBe('/v/P-Projekt')
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  expect(String((await ui.find({ key: 'toggle-projekt' }))?.text)).toBe('🗂️ Projekt')
  expect(String((await ui.find({ key: 'dir:p:/v/P-Projekt' }))?.text)).toContain('⏷')
  await ui.press({ key: 'file:p:/v/P-Projekt/notiz.md' })
  expect(opened).toContain('aibos-cockpit-file notiz.md')
  await ui.press({ key: 'dir:p:/v/P-Projekt' })
  expect(await ui.find({ key: 'file:p:/v/P-Projekt/notiz.md' })).toBeFalsy()
  await ui.unmount()
})

test('Projekt: ohne Ordner mit @/ ein Hinweis', async ($, on) => {
  await started($, on)
  expect(written.project).toBeUndefined()
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^kein Projekt/ })).toBeTruthy()
  await ui.unmount()
})

test('Monitor: letzter Zug, Summe der Session, Kosten und Kontext', async ($, on) => {
  await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'toggle-monitor' })
  expect(await ui.find({ type: 'Text', text: /^noch kein Zug gezählt$/ })).toBeTruthy()
  const usage = { input_tokens: 12, cache_read_input_tokens: 10000, cache_creation_input_tokens: 1200, output_tokens: 456, model: 'm' }
  await $.turn.complete({ ...TURN, usage })
  await $.turn.complete({ ...TURN, usage })
  await $.turn.complete({ ...TURN, agentId: 'sub', usage })
  await $.session.measure({ context: { tokens: 84000, window: 200000, percent: 42 }, rateLimits: [], cost: { usd: 1.234 } } as any)
  await $.turn.complete({ ...TURN, usage })
  await $.session.measure({ context: { tokens: 84000, window: 200000, percent: 42 }, rateLimits: [], cost: { usd: 1.734 } } as any)
  const texts = (await ui.findAll({ type: 'Text' })).map((x: any) => String(x.text)).join(' | ')
  expect(texts).toContain('Zug: 11k / 0.5k / $0.50')
  expect(texts).toContain('Session: 34k / 1.4k / $1.73')
  expect(texts).toContain('Kontext: 84k / 200k (42 %)')
  expect(texts).toContain('Input 11.212 (Cache gelesen 10.000, geschrieben 1.200) · Output 456')
  expect(texts).toContain('3 Züge seit dem Laden der Mod')
  await ui.unmount()
})

test('/cockpit: öffnet das Pane, sammelt mit Suche, antwortet nur für den Menschen', async ($, on) => {
  const { clock, calls, opened } = await started($, on)
  calls.length = 0
  opened.length = 0
  const run = $.command.run({ command: 'cockpit', args: '', origin: { kind: 'user' }, presentation: {} } as any)
  await clock.settle()
  const r: any = await run
  expect(opened).toContain('aibos-cockpit AIBOS Cockpit')
  expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
  expect(r.isTextDisplayOnly).toBe(true)
  expect(r.text).toBe(
    [
      'AIBOS Cockpit',
      'Toolkit (2): Assistent anja; skill-memo 6.1.0',
      'Einstellungen (2 Dateien)',
      'Hubs (1): aibex-aibos (default)',
      'Monitor: noch kein Zug gezählt',
      'Workspaces (1): v (lokal)',
      'Projekt: keines',
    ].join('\n'),
  )
  expect(r.text).not.toContain('Kommando')
})

test('/cockpit: Hubs mit Herkunft und verdeckt, Workspaces mit Art und Stand außer ok (F72)', async ($, on) => {
  const ws = JSON_OUT['--workspaces --json']
  const hubs = JSON_OUT['--hubs --json']
  JSON_OUT['--workspaces --json'] = JSON.stringify([
    { path: '/v', name: '§AIBOS', version: '0.8.0', kind: 'aibos', state: 'ok' },
    { path: '/c', name: '§Hugo', version: '0.7.3', kind: 'cloud', state: 'ok' },
    { path: '/f', name: '§ProbeFehlt', version: '0.8.0', kind: 'lokal', state: 'missing' },
    { path: '/l', name: '§ProbeLose', version: null, kind: 'lokal', state: 'unbound' },
  ])
  JSON_OUT['--hubs --json'] = JSON.stringify([
    { name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'vault', shadowed: false },
    { name: 'aibex-aibos', url: 'https://github.com/alt', origin: 'home', shadowed: true },
  ])
  try {
    const { clock } = await started($, on)
    const run = $.command.run({ command: 'cockpit', args: '', origin: { kind: 'user' }, presentation: {} } as any)
    await clock.settle()
    const r: any = await run
    const lines: string[] = r.text.split('\n')
    expect(lines).toContain('Hubs (2): aibex-aibos (vault), aibex-aibos (home, verdeckt)')
    expect(lines).toContain('Workspaces (4): §AIBOS (aibos), §Hugo (cloud), §ProbeFehlt (lokal, fehlt), §ProbeLose (lokal, nicht gebunden)')
  } finally {
    JSON_OUT['--workspaces --json'] = ws ?? ''
    JSON_OUT['--hubs --json'] = hubs ?? ''
  }
})

// Menüs der Workspaces (Spec 02; Memo 54, F86–F89).

const MENU_WS = JSON.stringify([
  { path: '/v', name: 'v', version: '0.8.0', kind: 'aibos', state: 'ok' },
  { path: '/h/Library/CloudStorage/GoogleDrive-a@b.c/Meine Ablage/§C', name: '§C', version: '0.7.3', kind: 'cloud', state: 'ok' },
  { path: '/f', name: '§Fehlt', version: '0.8.0', kind: 'lokal', state: 'missing' },
])

async function withMenuWorkspaces(fn: () => Promise<void>) {
  const before = JSON_OUT['--workspaces --json']
  JSON_OUT['--workspaces --json'] = MENU_WS
  FILES['/v/.git/config'] = '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://github.com/aibex-aibos/AIBOS\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n'
  try {
    await fn()
  } finally {
    JSON_OUT['--workspaces --json'] = before ?? ''
    delete FILES['/v/.git/config']
  }
}

const ADD_KEY = '-e POSIX path of (choose folder with prompt "Workspace hinzufügen")'
const removeKey = (path: string) =>
  [
    '-e on run argv',
    '-e button returned of (display dialog "Workspace aus der Liste nehmen?" & return & return & item 1 of argv buttons {"Abbrechen", "Aus der Liste nehmen"} default button 2 cancel button 1)',
    '-e end run',
    path,
  ].join(' ')

test('Menü der Titelzeile: ⋯ klappt Workspaces auf, „Workspace hinzufügen“ öffnet den Ordnerdialog (Memo 61)', async ($, on) => {
  const { calls, clock } = await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  expect(await ui.find({ key: 'dir:/v' })).toBeFalsy()
  await ui.press({ key: 'menu:#workspaces' })
  expect(await ui.find({ key: 'dir:/v' })).toBeTruthy()
  expect(await ui.find({ key: 'add-workspace' })).toBeTruthy()
  calls.length = 0
  JSON_OUT[ADD_KEY] = '/neu/§Vault/\n'
  try {
    await ui.press({ key: 'add-workspace' })
    await clock.settle()
    expect(calls[0]).toBe(`run /usr/bin/osascript ${ADD_KEY} @ undefined`)
    expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces add /neu/§Vault --yes @ undefined')
    expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
    expect(calls.some(c => c.startsWith('fill'))).toBe(false)
    expect(await ui.find({ key: 'add-workspace' })).toBeFalsy()
    // Abbrechen: osascript gibt nichts aus, aibos wird nicht gerufen.
    JSON_OUT[ADD_KEY] = ''
    calls.length = 0
    await ui.press({ key: 'menu:#workspaces' })
    await ui.press({ key: 'add-workspace' })
    await clock.settle()
    expect(calls.some(c => c.includes('--workspaces add'))).toBe(false)
  } finally {
    delete JSON_OUT[ADD_KEY]
  }
  await ui.unmount()
})

test('Menü eines Workspace: Session starten, Info, Aus der Liste nehmen; fehlender ohne Session starten', async ($, on) => {
  await withMenuWorkspaces(async () => {
    const { calls, clock } = await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'chevron-workspaces' })
    await ui.press({ key: 'menu:/v' })
    expect(await ui.find({ key: 'start:/v' })).toBeTruthy()
    expect(await ui.find({ key: 'info:/v' })).toBeTruthy()
    expect(await ui.find({ key: 'remove:/v' })).toBeTruthy()
    await ui.press({ key: 'menu:/f' })
    expect(await ui.find({ key: 'start:/f' })).toBeFalsy()
    expect(await ui.find({ key: 'info:/f' })).toBeTruthy()
    calls.length = 0
    JSON_OUT[removeKey('/f')] = 'Aus der Liste nehmen\n'
    try {
      await ui.press({ key: 'remove:/f' })
      await clock.settle()
      expect(calls[0]).toBe(`run /usr/bin/osascript ${removeKey('/f')} @ undefined`)
      expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces remove /f --yes @ undefined')
      expect(await ui.find({ key: 'remove:/f' })).toBeFalsy()
      // Abbrechen: kein Aufruf von aibos.
      JSON_OUT[removeKey('/f')] = ''
      calls.length = 0
      await ui.press({ key: 'menu:/f' })
      await ui.press({ key: 'remove:/f' })
      await clock.settle()
      expect(calls.some(c => c.includes('--workspaces remove'))).toBe(false)
    } finally {
      delete JSON_OUT[removeKey('/f')]
    }
    await ui.unmount()
  })
})

test('Menü im Projekt: auch ein Workspace hat dort nur „Session starten“', async ($, on) => {
  const before = JSON_OUT['--workspaces --json']
  JSON_OUT['--workspaces --json'] = JSON.stringify([{ path: '/v/P-Projekt', name: 'P-Projekt', version: '0.8.0', kind: 'lokal', state: 'ok' }])
  try {
    const { clock } = world(on, '/v/P-Projekt')
    await $.session.start({ cwd: '/v/P-Projekt', surface: 'desktop', isInteractive: true })
    await clock.settle()
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'menu:p:/v/P-Projekt' })
    expect(await ui.find({ key: 'start:p:/v/P-Projekt' })).toBeTruthy()
    expect(await ui.find({ key: 'info:p:/v/P-Projekt' })).toBeFalsy()
    await ui.unmount()
  } finally {
    JSON_OUT['--workspaces --json'] = before ?? ''
  }
})

test('Info: Pfad, Art mit Cloud-Dienst, Version, GitHub-Ort aus .git/config; Klick daneben schließt (F88, F89)', async ($, on) => {
  await withMenuWorkspaces(async () => {
    const { calls } = await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    await ui.press({ key: 'chevron-workspaces' })
    await ui.press({ key: 'menu:/v' })
    calls.length = 0
    await ui.press({ key: 'info:/v' })
    expect(calls).toEqual(['read /v/.git/config'])
    expect(await ui.find({ key: 'info:/v' })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: 'Pfad: /v' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'Art: AIBOS-Drive' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'Version: AIBOS 0.8.0' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'GitHub: github.com/aibex-aibos/AIBOS' })).toBeTruthy()
    // B82: Zeilen brechen um und sind nicht gedimmt.
    const pathLine: any = await ui.find({ type: 'Text', text: 'Pfad: /v' })
    expect(pathLine?.props?.wrap).toBe('wrap')
    expect(pathLine?.props?.dimColor).toBeFalsy()
    await ui.press({ key: 'shut-0' })
    expect(await ui.find({ type: 'Text', text: 'Pfad: /v' })).toBeFalsy()
    const cloud = '/h/Library/CloudStorage/GoogleDrive-a@b.c/Meine Ablage/§C'
    await ui.press({ key: `menu:${cloud}` })
    await ui.press({ key: `info:${cloud}` })
    expect(await ui.find({ type: 'Text', text: 'Art: Cloud-Drive · Google Drive (a@b.c)' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^GitHub:/ })).toBeFalsy()
    await ui.press({ key: 'menu:/f' })
    expect(await ui.find({ type: 'Text', text: /^Art: Cloud-Drive/ })).toBeFalsy()
    calls.length = 0
    await ui.press({ key: 'info:/f' })
    expect(calls).toEqual([])
    expect(await ui.find({ type: 'Text', text: 'Version: AIBOS 0.8.0 · fehlt' })).toBeTruthy()
    await ui.unmount()
  })
})

test('Liste neu: ein Bash-Aufruf von aibos --workspaces remove sammelt am Zugende mit Suche, sonst nicht', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  const { clock, calls } = await started($, on)
  calls.length = 0
  await $.tool.call({ tool: 'Bash', command: 'ls /v' })
  await $.turn.complete(TURN)
  await clock.settle()
  expect(calls.some(c => c.startsWith('run '))).toBe(false)
  await $.tool.call({ tool: 'Bash', command: '/h/.aibos/bin/aibos --workspaces remove /f --yes' })
  await $.turn.complete(TURN)
  await clock.settle()
  expect(calls).toContain('run /h/.aibos/bin/aibos --workspaces --json @ /v')
  calls.length = 0
  await $.turn.complete(TURN)
  await clock.settle()
  expect(calls.some(c => c.startsWith('run '))).toBe(false)
})
