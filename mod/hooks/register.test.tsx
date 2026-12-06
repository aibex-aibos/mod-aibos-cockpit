import { expect, mock, test } from 'claude-code/testing'

import type { Blueprint } from '../types'

// Zeitpunkte des Sammelns (Spec 01, Sammeln und Blaupause; Memo 16, Schritt 4).

const FILES: Record<string, string> = {
  '/v/.aibos/config.yaml': 'aibos: 0.7.3\nassistant: anja\n',
  '/v/.aibos/lock.yaml': 'schema: 1\npackages:\n  skill-memo:\n    version: 6.1.0\n    hub: aibex-aibos\n',
  '/v/.aibos/workspace.yaml': 'remotes: {}\n',
  '/h/.aibos/config.yaml': 'hosts: [claude-code]\n',
}

// Was die Mod zuletzt in die Blaupause schrieb; vor dem ersten Schreiben der Anfangswert.
const EMPTY: Blueprint = { workspaces: [], isSearched: false, isCollecting: false }
let written: Blueprint = EMPTY


const VAULTS = '=> 1 vault\n   aibos 0.7.3  /v  (session)\n'

function world(on: any) {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/h' })
  const calls: string[] = []
  written = EMPTY
  on('state.set', async (_: any, e: any, next: any) => {
    if (e.key === 'blueprint') written = e.value.value
    return next(e)
  })
  on('session.cwd', () => ({ value: '/v' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.read', (_: any, e: any) => {
    calls.push(`read ${e.path}`)
    const text = FILES[e.path]
    if (text === undefined) throw new Error(`read ${e.path} failed: ENOENT`)
    return { value: text }
  })
  on('fs.stat', (_: any, e: any) => {
    calls.push(`stat ${e.path}`)
    if (FILES[e.path] === undefined) throw new Error(`stat ${e.path} failed: ENOENT`)
    return { value: { kind: 'file', size: 1, mtimeMs: 0 } }
  })
  on('process.run', (_: any, e: any) => {
    calls.push(`run ${e.argv.join(' ')}`)
    return { value: { exitCode: 0, stdout: VAULTS, stderr: '' } }
  })
  return { clock, calls }
}

const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'completed' } as any

test('Start: nichts im Start selbst, danach Sammeln mit Suche', async ($, on) => {
  const { clock, calls } = world(on)

  await $.session.start({ cwd: '/v', surface: 'desktop', isInteractive: true })
  expect(calls).toEqual([])

  await clock.settle()
  expect(calls).toContain('run /h/.aibos/bin/aibos --vaults')
  expect(calls).toContain('stat /v/.aibos/workspace.yaml')

  const b = written
  expect(b.isCollecting).toBe(false)
  expect(b.isSearched).toBe(true)
  expect(b.workspaces).toEqual([{ name: 'v', root: '/v' }])
  expect(b.data?.assistant).toBe('anja')
  expect(b.data?.packages.map(p => `${p.name} ${p.version}`)).toEqual(['skill-memo 6.1.0'])
  expect(b.data?.hubs.map(h => h.origin)).toEqual(['default'])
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
  expect((written).workspaces).toEqual([{ name: 'v', root: '/v' }])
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

test('Leiste: Abschnitte in der Reihenfolge F7, Workspaces zugeklappt', async ($, on) => {
  await started($, on)
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  const titles: string[] = []
  const chevrons: string[] = []
  for (const id of ['hubs', 'bausteine', 'einstellungen', 'workspaces']) {
    titles.push(String((await ui.find({ key: `toggle-${id}` }))?.text ?? ''))
    chevrons.push(String((await ui.find({ key: `chevron-${id}` }))?.text ?? ''))
  }
  expect(titles).toEqual(['Hubs (1)', 'Bausteine (2)', 'Einstellungen (2)', 'Workspaces (1)'])
  expect(chevrons).toEqual(['▾', '▾', '▾', '▸'])
  expect(await ui.find({ type: 'Text', text: /^Skills$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^memo 6\.1\.0$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Assistenten$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^anja · aktiv$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^v \/v$/ })).toBeFalsy()
  await ui.unmount()
})

test('Leiste: Klappen zeigt die Workspaces, Zeichnen ruft weder $.fs noch $.process (F30)', async ($, on) => {
  const { calls } = await started($, on)
  calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'chevron-workspaces' })
  expect(String((await ui.find({ key: 'chevron-workspaces' }))?.text)).toBe('▾')
  expect(await ui.find({ type: 'Text', text: /\/v/ })).toBeTruthy()
  await ui.press({ key: 'toggle-hubs' })
  expect(String((await ui.find({ key: 'chevron-hubs' }))?.text)).toBe('▸')
  expect(calls).toEqual([])
  await ui.unmount()
})

test('Leiste: ↻ sammelt neu, mit Suche', async ($, on) => {
  const { calls, clock } = await started($, on)
  calls.length = 0
  const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(calls).toContain('run /h/.aibos/bin/aibos --vaults')
  await ui.unmount()
})

test('Leiste: Hinweis im Abschnitt, die anderen bleiben (F5)', async ($, on) => {
  FILES['/v/.aibos/lock.yaml'] = 'packages:\n  a: 1\n    b: 2'
  try {
    await started($, on)
    const ui = await $.ui.mount({ ...PANE_PROPS, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: /lock\.yaml nicht lesbar/ })).toBeTruthy()
    expect(String((await ui.find({ key: 'toggle-hubs' }))?.text)).toBe('Hubs (1)')
    await ui.unmount()
  } finally {
    FILES['/v/.aibos/lock.yaml'] = 'schema: 1\npackages:\n  skill-memo:\n    version: 6.1.0\n    hub: aibex-aibos\n'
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
