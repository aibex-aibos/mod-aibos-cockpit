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
