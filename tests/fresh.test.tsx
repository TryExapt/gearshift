// v71 (Dec 10, 2026): "Start fresh when switching models". A switch on a long
// thread first has the session write a short brief and clear itself; the panel
// then switches it and tells it to carry on from the brief. Whatever goes
// wrong, the session ends up switched the plain way.
import { expect, test } from 'claude-code/testing'

import { internals } from '../hooks/register'
import { ALL_ON, CODE, FABLE, NOW, OPUS, SONNET, fakeApp, pause, row, shared, speed, start, until, world } from './world'

const OPTS = { ...ALL_ON, autoSwitchModel: false, freshOnSwitch: true }
const SLOW = { timeoutMs: 30000, options: OPTS }
const settle = async () => {
  for (let i = 0; i < 8; i++) await pause()
}
const seconds = async (w: any, n: number) => {
  for (let i = 0; i < n / 20; i++) {
    await w.clock.advance(20_000)
    await settle()
  }
}
const burn = (ctx: number, minsAgo = 1) => ({ inPerMin: 0, outPerMin: 0, readPerMin: 0, writePerMin: 0, ctx, isFast: false, at: NOW - minsAgo * 60000 })
const tip = (pick: string) => ({ step: 'Pick the logo.', isGood: pick === 'fable', pick, why: 'This work is normal building.' })
const need = (id: string, model: string, pick: string, ctx: number, over: Record<string, unknown> = {}) =>
  row(id, { isRunning: false, bucket: 'needs', forYou: 'Pick the logo.', status: '⏳ Not yet: waiting on you', hasRecap: true, progress: undefined, speed: speed(model), fable: tip(pick), burn: burn(ctx), ...over })
// The session list can't be read, so the rows the test shared stay as they are.
const setup = (on: any, rows: any[], sess: any[], files: Record<string, string> = {}) => {
  const app = fakeApp(sess)
  const w = world(on, {
    files,
    store: { 'shared-snapshot': shared(rows), 'latest-code': CODE },
    app: { handle: (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: 'nope', isError: true } } as any) : app.handle(e)) },
  })
  return { app, w }
}
const msgs = (w: any, id: string) => w.calls.filter((c: any) => /send_message$/.test(c.tool) && c.session_id === id)
const briefFile = (w: any, id: string) => String(msgs(w, id)[0].message).match(/\/\.claude\/gearshift-briefs\/[\w-]+\.md/)![0]

test('a long thread writes its brief and clears itself before the switch; then it is switched and told to carry on', SLOW, async ($, on) => {
  const files: Record<string, string> = {}
  const { app, w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, state: 'idle' }], files)
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()

  // Asked for the brief; not switched yet.
  expect(msgs(w, 'a')).toHaveLength(1)
  expect(msgs(w, 'a')[0].message).toMatch(/hand-off brief/)
  expect(msgs(w, 'a')[0].message).toMatch(/clear_session/)
  expect(msgs(w, 'a')[0].message).toMatch(/move to Opus/)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.toasts.filter(t => /starts fresh on Opus/.test(t))).toHaveLength(1)
  expect(await until(ui, { type: 'Text', text: /^Starting fresh on Opus/ })).toBeDefined()

  // Two minutes with no brief: nothing happens.
  await seconds(w, 120)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(msgs(w, 'a')).toHaveLength(1)

  // The brief is written while the session is still replying: still nothing.
  files[briefFile(w, 'a')] = 'Goal: pick the logo.'
  app.find('a')!.state = 'working'
  await seconds(w, 60)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(msgs(w, 'a')).toHaveLength(1)

  // The reply ends; a moment later (the app has cleared the thread) it is
  // switched and told to carry on from the brief.
  app.find('a')!.state = 'idle'
  await seconds(w, 100)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect(msgs(w, 'a')).toHaveLength(2)
  expect(msgs(w, 'a')[1].message).toMatch(/Read the hand-off brief at .*gearshift-briefs/)
  expect(msgs(w, 'a')[1].message).toMatch(/now runs on Opus/)
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  expect(w.toasts.filter(t => /started fresh on Opus/.test(t))).toHaveLength(1)

  // And only once.
  await seconds(w, 120)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(msgs(w, 'a')).toHaveLength(2)
  await ui.unmount()
})

test('a short thread just switches, as before', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', internals.FRESH_MIN_CTX - 1)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(msgs(w, 'a')).toHaveLength(0)
  await ui.unmount()
})

test('setting off (a new install): a long thread just switches too', { timeoutMs: 30000, options: { ...ALL_ON, autoSwitchModel: false } }, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(msgs(w, 'a')).toHaveLength(0)
  await ui.unmount()
})

test('the app refuses the message: switched the plain way at once', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, refuseMessage: 'Error: session is busy' }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.store.get('fresh:a')).toBeUndefined()
  await ui.unmount()
})

test('no brief after 15 minutes: switched the plain way; a brief that still comes later gets its carry-on', SLOW, async ($, on) => {
  const files: Record<string, string> = {}
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, state: 'idle' }], files)
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  await seconds(w, 14 * 60)
  expect(w.sets('model', 'a')).toHaveLength(0)
  await seconds(w, 2 * 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(msgs(w, 'a')).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: /^Starting fresh/ })).toBeUndefined()

  // Late brief: the session has cleared itself, so it must be told to carry on.
  files[briefFile(w, 'a')] = 'Goal: pick the logo.'
  await seconds(w, 100)
  expect(msgs(w, 'a')).toHaveLength(2)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  await ui.unmount()
})

test('the automatic switch starts a long thread fresh too, and asks for the brief only once', { timeoutMs: 30000, options: { ...ALL_ON, freshOnSwitch: true } }, async ($, on) => {
  const files: Record<string, string> = {}
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, state: 'idle' }], files)
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await seconds(w, 8 * 60)
  expect(msgs(w, 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')).toHaveLength(0)
  files[briefFile(w, 'a')] = 'Goal: pick the logo.'
  await seconds(w, 100)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect(msgs(w, 'a')).toHaveLength(2)
  await ui.unmount()
})

test('Hurry on a long thread: Opus and fast mode both wait for the brief, then both are set', SLOW, async ($, on) => {
  const files: Record<string, string> = {}
  const { app, w } = setup(on, [row('a', { speed: speed(SONNET), burn: burn(150000) })], [{ id: 'a', isRunning: true, model: SONNET, state: 'working', events: '[user] go\n[assistant] Working on it.' }], files)
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { key: 'hurry-off-a' })
  expect(msgs(w, 'a')).toHaveLength(1)
  expect(msgs(w, 'a')[0].message).toMatch(/move to Opus with fast mode/)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.sets('fast', 'a')).toHaveLength(0)
  files[briefFile(w, 'a')] = 'Goal.'
  app.find('a')!.state = 'idle'
  await seconds(w, 100)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect(w.sets('fast', 'a')[0]).toMatchObject({ enabled: true })
  expect(msgs(w, 'a')).toHaveLength(2)
  await ui.unmount()
})

test('Hurry pressed off before the brief came: the thread is never put on Opus or fast mode', SLOW, async ($, on) => {
  const files: Record<string, string> = {}
  const { app, w } = setup(on, [row('a', { speed: speed(SONNET), burn: burn(150000) })], [{ id: 'a', isRunning: true, model: SONNET, state: 'working', events: '[user] go\n[assistant] Working on it.' }], files)
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { key: 'hurry-off-a' })
  expect(msgs(w, 'a')).toHaveLength(1)
  await ui.press({ key: 'hurry-off-a' })
  await until(ui, { key: 'hurry-on-a' })
  expect(w.store.get('fresh:a')).not.toHaveProperty('model')
  expect(w.store.get('fresh:a')).not.toHaveProperty('fast')
  files[briefFile(w, 'a')] = 'Goal.'
  app.find('a')!.state = 'idle'
  await seconds(w, 100)
  // It still cleared itself, so it is told to carry on; nothing is switched.
  expect(msgs(w, 'a')).toHaveLength(2)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.sets('fast', 'a').filter((c: any) => c.enabled === true)).toHaveLength(0)
  await ui.unmount()
})

test('the user picks Fable while an automatic fresh start waits: it is never moved off Fable', { timeoutMs: 30000, options: { ...ALL_ON, freshOnSwitch: true } }, async ($, on) => {
  const files: Record<string, string> = {}
  const { app, w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, state: 'idle' }], files)
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await seconds(w, 4 * 60)
  expect(msgs(w, 'a')).toHaveLength(1)
  // Their own choice, in the app's model menu.
  app.find('a')!.model = FABLE
  files[briefFile(w, 'a')] = 'Goal.'
  await seconds(w, 100)
  expect(msgs(w, 'a')).toHaveLength(2)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(app.find('a')!.model).toBe(FABLE)
  await ui.unmount()
})

test('right after a fresh start, another switch does not ask for a second brief', SLOW, async ($, on) => {
  const files: Record<string, string> = {}
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET, state: 'idle' }], files)
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  files[briefFile(w, 'a')] = 'Goal.'
  await seconds(w, 100)
  expect(msgs(w, 'a')).toHaveLength(2)
  // The card still shows the old thread's size; a second switch must go the plain way.
  expect(await internals.freshFirst($ as any, need('a', OPUS, 'opus', 150000) as any, { model: SONNET })).toBe(false)
  expect(msgs(w, 'a')).toHaveLength(2)
  await ui.unmount()
})

test('joining a fresh start: the automatic switch never replaces a model the user chose', () => {
  const rec = { at: 1, file: 'f', ctx: 1 }
  // A click's Fable stays when the automatic switch wants Sonnet.
  expect(internals.freshJoin({ ...rec, model: FABLE }, { model: SONNET }, 'auto', false).model).toBe(FABLE)
  // Hurry's Opus stays too.
  expect(internals.freshJoin({ ...rec, model: OPUS, fast: true, from: 'hurry' }, { model: SONNET }, 'auto', false).model).toBe(OPUS)
  // A click replaces what the automatic switch wanted.
  expect(internals.freshJoin({ ...rec, model: SONNET, from: 'auto' }, { model: FABLE }, '', false)).toMatchObject({ model: FABLE })
  expect(internals.freshJoin({ ...rec, model: SONNET, from: 'auto' }, { model: FABLE }, '', false)).not.toHaveProperty('from')
  // Hurry off: its Opus and fast mode go; fast mode is turned off only if it was on.
  expect(internals.freshJoin({ ...rec, model: OPUS, fast: true, from: 'hurry' }, { fast: false }, '', false)).toEqual(rec)
  expect(internals.freshJoin({ ...rec, model: OPUS, fast: true, from: 'hurry' }, { fast: false }, '', true)).toEqual({ ...rec, fast: false })
})

test('the words for what a thread moves to', () => {
  expect(internals.freshTo({ model: OPUS })).toBe('Opus')
  expect(internals.freshTo({ model: OPUS, fast: true })).toBe('Opus with fast mode')
  expect(internals.freshTo({ model: SONNET, fast: false })).toBe('Sonnet at normal speed')
  expect(internals.freshTo({ fast: true })).toBe('fast mode')
  expect(internals.freshTo({ fast: false })).toBe('normal speed')
  expect(internals.freshAsk('C:/x/b.md', 'Opus', 150000)).toMatch(/about 150,000 tokens/)
})
