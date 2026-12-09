// v66: "It should never be moved automatically off Fable."
import { expect, test } from 'claude-code/testing'

import { ALL_ON, CODE, FABLE, NOW, OPUS, SONNET, pause, row, shared, speed, start, until, world, fakeApp } from './world'

const SLOW = { timeoutMs: 30000, options: ALL_ON }
const settle = async () => {
  for (let i = 0; i < 8; i++) await pause()
}
const minutes = async (w: any, n: number) => {
  for (let i = 0; i < n; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
}
const tip = (pick: string, step = 'Pick the logo.') => ({ step, isGood: pick === 'fable', pick, why: 'This work is routine.' })
const need = (id: string, model: string, pick: string, over: Record<string, unknown> = {}) =>
  row(id, { isRunning: false, bucket: 'needs', forYou: 'Pick the logo.', status: '⏳ Not yet: waiting on you', hasRecap: true, progress: undefined, speed: speed(model), fable: tip(pick), ...over })

test('a session on Fable is never switched off it by itself, working, waiting or finished', SLOW, async ($, on) => {
  const rows = [
    need('s', FABLE, 'sonnet'),
    need('o', FABLE, 'opus'),
    need('d', FABLE, 'sonnet', { bucket: 'done', forYou: '', status: '✅ OK to archive' }),
    // A control: a session not on Fable is still switched.
    need('c', SONNET, 'opus'),
  ]
  const app = fakeApp([{ id: 's', model: FABLE }, { id: 'o', model: FABLE }, { id: 'd', model: FABLE }, { id: 'c', model: SONNET }])
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE }, app: { handle: (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: 'nope', isError: true } } as any) : app.handle(e)) } })
  const ui = await start($)
  await until(ui, { key: 'card-s' })
  await minutes(w, 3)
  for (const id of ['s', 'o', 'd']) expect([id, w.sets('model', id).length]).toEqual([id, 0])
  expect(w.sets('model', 'c').length).toBeGreaterThan(0)
  // The card says why, and still offers the button.
  expect(await ui.find({ type: 'Text', text: /^Staying on Fable: Gearshift never moves a session off Fable/ })).toBeDefined()
  expect(await ui.find({ key: 'model-on-s' })).toBeDefined()
  await ui.unmount()
})

test('the list is a minute old and says Sonnet, but the user just chose Fable: no switch', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'c', model: FABLE }])
  const w = world(on, { store: { 'shared-snapshot': shared([need('c', SONNET, 'opus')]), 'latest-code': CODE }, app: { handle: (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: 'nope', isError: true } } as any) : app.handle(e)) } })
  const ui = await start($)
  await until(ui, { key: 'card-c' })
  await minutes(w, 3)
  expect(w.sets('model', 'c')).toHaveLength(0)
  expect(app.find('c')?.model).toBe(FABLE)
  await ui.unmount()
})

test('Hurry upkeep leaves a session the user put on Fable alone', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'h', model: FABLE }])
  const w = world(on, {
    store: { 'shared-snapshot': shared([need('h', FABLE, 'opus')]), 'latest-code': CODE, 'hurry:h': { model: OPUS, at: NOW - 3600000 } },
    app: { handle: (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: 'nope', isError: true } } as any) : app.handle(e)) },
  })
  const ui = await start($)
  await until(ui, { key: 'card-h' })
  await minutes(w, 8)
  expect(w.sets('model', 'h')).toHaveLength(0)
  expect(w.sets('fast', 'h')).toHaveLength(0)
  await ui.unmount()
})
