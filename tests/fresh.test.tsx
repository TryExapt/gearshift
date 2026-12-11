// v71/v72 (Dec 10, 2026): "Start fresh when switching models". A switch on a
// long thread waits until the thread is shrunk to a summary: the session's own
// copy of the panel does that with Claude Code's built-in compact, between
// turns. Then the switch is made. Whatever goes wrong, the session ends up
// switched the plain way.
import { expect, test } from 'claude-code/testing'

import { internals } from '../hooks/register'
import { ALL_ON, CODE, FABLE, NOW, OPUS, SONNET, fakeApp, pause, row, shared, speed, start, until, world } from './world'

const OPTS = { ...ALL_ON, autoSwitchModel: false, freshOnSwitch: true }
const SLOW = { timeoutMs: 30000, options: OPTS }
const AUTO = { timeoutMs: 30000, options: { ...ALL_ON, freshOnSwitch: true } }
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
const setup = (on: any, rows: any[], sess: any[]) => {
  const app = fakeApp(sess)
  const w = world(on, {
    store: { 'shared-snapshot': shared(rows), 'latest-code': CODE },
    app: { handle: (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: 'nope', isError: true } } as any) : app.handle(e)) },
  })
  return { app, w }
}
const msgs = (w: any) => w.calls.filter((c: any) => /send_message$/.test(c.tool))
// What the session's own copy of the panel does, in another window.
const shrunkElsewhere = (w: any, id: string) => w.store.set('fresh:' + id, { ...(w.store.get('fresh:' + id) as any), compacted: NOW })

// The panel's own session (shrunk with Claude Code's compact) is proven on a
// real session: the test kit loads the panel apart from this file, so a test
// can't make one of its sessions the panel's own.

test("another session's long thread: this panel waits for that session's own panel to shrink it, then switches it", SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  await seconds(w, 120)
  // Never shrinks someone else's thread itself, and never messages it.
  expect(w.compacts).toHaveLength(0)
  expect(msgs(w)).toHaveLength(0)
  expect(w.sets('model', 'a')).toHaveLength(0)

  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  await seconds(w, 120)
  expect(w.sets('model', 'a')).toHaveLength(1)
  await ui.unmount()
})

test('a short thread just switches, as before', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', internals.FRESH_MIN_CTX - 1)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.store.get('fresh:a')).toBeUndefined()
  await ui.unmount()
})

test('setting off (a new install): a long thread just switches too', { timeoutMs: 30000, options: { ...ALL_ON, autoSwitchModel: false } }, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.store.get('fresh:a')).toBeUndefined()
  await ui.unmount()
})

test('not shrunk after 15 minutes (the session has no panel open): switched the plain way, once', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  await seconds(w, 14 * 60)
  expect(w.sets('model', 'a')).toHaveLength(0)
  await seconds(w, 2 * 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.toasts.filter(t => /could not be shrunk first/.test(t))).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: /^Starting fresh/ })).toBeUndefined()
  await seconds(w, 5 * 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  await ui.unmount()
})

test('the automatic switch starts a long thread fresh too, and sets it up only once', AUTO, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await seconds(w, 8 * 60)
  expect(w.toasts.filter(t => /shrunk to what still matters/.test(t))).toHaveLength(1)
  expect(w.sets('model', 'a')).toHaveLength(0)
  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  await ui.unmount()
})

test('the user picks Fable while an automatic fresh start waits: it is never moved off Fable', AUTO, async ($, on) => {
  const { app, w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await seconds(w, 4 * 60)
  expect(w.store.get('fresh:a')).toMatchObject({ model: OPUS, from: 'auto' })
  // Their own choice, in the app's model menu.
  app.find('a')!.model = FABLE
  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(app.find('a')!.model).toBe(FABLE)
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  await ui.unmount()
})

test('Hurry on a long thread: Opus and fast mode both wait, then both are set', SLOW, async ($, on) => {
  const { w } = setup(on, [row('a', { speed: speed(SONNET), burn: burn(150000) })], [{ id: 'a', isRunning: true, model: SONNET, events: '[user] go\n[assistant] Working on it.' }])
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { key: 'hurry-off-a' })
  expect(w.store.get('fresh:a')).toMatchObject({ model: OPUS, fast: true, from: 'hurry' })
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.sets('fast', 'a')).toHaveLength(0)
  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect(w.sets('fast', 'a')[0]).toMatchObject({ enabled: true })
  await ui.unmount()
})

test('Hurry pressed off before the thread was shrunk: it is never put on Opus or fast mode', SLOW, async ($, on) => {
  const { w } = setup(on, [row('a', { speed: speed(SONNET), burn: burn(150000) })], [{ id: 'a', isRunning: true, model: SONNET, events: '[user] go\n[assistant] Working on it.' }])
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { key: 'hurry-off-a' })
  await ui.press({ key: 'hurry-off-a' })
  await until(ui, { key: 'hurry-on-a' })
  expect(w.store.get('fresh:a')).not.toHaveProperty('model')
  expect(w.store.get('fresh:a')).not.toHaveProperty('fast')
  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.sets('fast', 'a').filter((c: any) => c.enabled === true)).toHaveLength(0)
  await ui.unmount()
})

test('right after a fresh start, another switch does not shrink the thread a second time', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  shrunkElsewhere(w, 'a')
  await seconds(w, 60)
  const done = (w.store.get('fresh:a') as any).done
  expect(done).toBeGreaterThan(0)
  // The card still shows the old thread's size; Hurry now switches the plain way.
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await settle()
  expect(w.sets('fast', 'a').filter((c: any) => c.enabled === true)).toHaveLength(1)
  expect((w.store.get('fresh:a') as any).done).toBe(done)
  await ui.unmount()
})

test('joining a fresh start: the automatic switch never replaces a model the user chose', () => {
  const rec = { at: 1, ctx: 1 }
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
})

// v75 (Dec 11, 2026: "when I go to hit the button, nothing happens").
test('a new session is not a long thread: what every reply carries anyway (instructions, tools) is not counted', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'fable', 160000, { burn: { ...burn(160000), base: 115000 } })], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'fable-on-a' })
  await ui.press({ key: 'fable-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: FABLE })
  expect(w.store.get('fresh:a')).toBeUndefined()
  await ui.unmount()
})

test('a thread that grew long past that still starts fresh', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 250000, { burn: { ...burn(250000), base: 115000 } })], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.store.get('fresh:a')).toMatchObject({ model: OPUS })
  await ui.unmount()
})

test('while a fresh start waits, the card says so and a second press switches now', SLOW, async ($, on) => {
  const { w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(0)
  await until(ui, { key: 'model-now-a' })
  expect(await ui.find({ key: 'model-on-a' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Moving to Opus/ })).toBeDefined()
  await ui.press({ key: 'model-now-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  expect(await ui.find({ type: 'Text', text: /^Starting fresh/ })).toBeUndefined()
  // Not switched a second time when the 15 minutes pass.
  await seconds(w, 17 * 60)
  expect(w.sets('model', 'a')).toHaveLength(1)
  await ui.unmount()
})

test('picked in the app\'s own model menu while a fresh start waits: nothing is shrunk or switched, and the card stops saying so', SLOW, async ($, on) => {
  const { app, w } = setup(on, [need('a', SONNET, 'opus', 150000)], [{ id: 'a', model: SONNET }])
  const ui = await start($)
  await until(ui, { key: 'model-on-a' })
  await ui.press({ key: 'model-on-a' })
  await settle()
  app.find('a')!.model = OPUS
  await seconds(w, 60)
  expect((w.store.get('fresh:a') as any).done).toBeGreaterThan(0)
  expect(w.sets('model', 'a')).toHaveLength(0)
  expect(w.compacts).toHaveLength(0)
  expect(await ui.find({ type: 'Text', text: /^Starting fresh/ })).toBeUndefined()
  expect(await ui.find({ key: 'model-now-a' })).toBeUndefined()
  await ui.unmount()
})
