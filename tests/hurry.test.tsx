// Hurry must never look as if it switched itself off. Each test here is one of
// the ways it used to (or could): a list from another panel made before the
// click, a session busy mid-reply, quitting Claude, the app refusing, two
// panels at once, an older copy of the panel, a store that can't be read.
import { expect, test } from 'claude-code/testing'

import { internals } from '../hooks/register'
import { ALL_ON, CODE, NOW, OPUS, SONNET, fakeApp, pause, row, shared, speed, start, until, world } from './world'

// These tests replay many minutes of panel life; the 5 s default is too tight on a busy PC.
const SLOW = { timeoutMs: 30000, options: ALL_ON }

const WORKING = '[user] go\n[assistant] Working on it.'
const tip = (pick: string, why: string) => ({ step: 'Reviewer check', isGood: pick === 'fable', pick, why })
const settle = async () => {
  for (let i = 0; i < 6; i++) await pause()
}
const hurryShown = async (ui: any, id: string) =>
  (await ui.find({ key: 'hurry-off-' + id })) !== undefined && (await ui.find({ key: 'hurry-on-' + id })) === undefined

test('Hurry pressed while Claude is mid-reply: stays on for the whole reply, asked for once', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: true, busy: true, model: SONNET, events: WORKING }])
  const w = world(on, { app, store: { 'shared-snapshot': shared([row('a', { speed: speed(SONNET) })]), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { key: 'hurry-off-a' })
  expect(await ui.find({ type: 'Text', text: '🚀 Hurry is on' })).toBeDefined()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('model', 'a')[0]).toMatchObject({ model: OPUS })
  expect(w.sets('fast', 'a')).toHaveLength(1)
  expect(w.sets('fast', 'a')[0]).toMatchObject({ enabled: true })
  expect(w.store.get('hurry:a')).toMatchObject({ model: OPUS })
  expect((w.store.get('hurry') as any).a).toMatchObject({ model: OPUS })
  expect(w.toasts.filter(t => /Hurry is on/.test(t))).toHaveLength(1)

  // v79: the card also says what the app really runs until the switch lands.
  expect(await ui.find({ type: 'Text', text: '⏳ Running now: Sonnet' })).toBeDefined()

  // 14 minutes of a long reply: the app keeps reporting Sonnet, fast off.
  for (let m = 1; m <= 14; m++) {
    // Another panel shares a list made before the click, with no Hurry on it.
    if (m % 3 === 0) w.store.set('shared-snapshot', shared([row('a', { speed: speed(SONNET) })], { checkedAt: NOW + m * 60000 + 1, rev: NOW + m * 60000 + 1 }))
    await w.clock.advance(60000)
    await settle()
    expect(await hurryShown(ui, 'a')).toBe(true)
  }
  // Not asked again and again while the reply runs, and never a second pop-up.
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('fast', 'a')).toHaveLength(1)
  expect(w.toasts.filter(t => /Hurry/.test(t))).toHaveLength(1)

  // The reply ends: the app takes what it was holding. Nothing more to do.
  app.finishReply('a')
  expect(app.find('a')).toMatchObject({ model: OPUS, fast: true })
  for (let m = 0; m < 5; m++) {
    await w.clock.advance(60000)
    await settle()
    expect(await hurryShown(ui, 'a')).toBe(true)
  }
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('fast', 'a')).toHaveLength(1)
  expect(await ui.find({ type: 'Text', text: '✓ Running now: Opus + fast' })).toBeDefined()
  await ui.unmount()
})

test('quitting Claude resets every session: Hurry is put back quietly and the card never says off', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: false, model: OPUS, fast: true, events: WORKING, lastActivityAt: new Date(NOW - 60000).toISOString() }])
  const w = world(on, {
    app,
    store: { 'shared-snapshot': shared([row('a', { isRunning: false, bucket: 'needs', forYou: 'Say go.', speed: speed(OPUS, 'on'), hurry: { model: OPUS, at: NOW - 5000 } })]), 'latest-code': CODE, 'hurry:a': { model: OPUS, at: NOW - 5000 } },
  })
  const ui = await start($)
  await until(ui, { key: 'hurry-off-a' })
  await settle()
  expect(w.sets('model')).toHaveLength(0)
  app.restart(SONNET)
  for (let m = 0; m < 6; m++) {
    await w.clock.advance(60000)
    await settle()
    expect(await hurryShown(ui, 'a')).toBe(true)
  }
  expect(app.find('a')).toMatchObject({ model: OPUS, fast: true })
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('fast', 'a')).toHaveLength(1)
  expect(w.toasts).toHaveLength(0)
  await ui.unmount()
})

test('the app says no: the card says so, Hurry stays on, and it goes through on a later try', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: false, model: SONNET, events: WORKING, refuseModel: 'Session state unavailable; cannot verify tool permissions' }])
  const w = world(on, { app, store: { 'shared-snapshot': shared([row('a', { isRunning: false, bucket: 'needs', forYou: 'Say go.', speed: speed(SONNET) })]), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await ui.press({ key: 'hurry-on-a' })
  await until(ui, { type: 'Text', text: /^Your Claude app has not made the switch yet/ })
  expect(await hurryShown(ui, 'a')).toBe(true)
  expect(w.toasts.filter(t => /has not switched it yet/.test(t))).toHaveLength(1)
  // Still refused a few minutes later: still on, still honest, no new pop-up.
  for (let m = 0; m < 4; m++) {
    await w.clock.advance(60000)
    await settle()
    expect(await hurryShown(ui, 'a')).toBe(true)
  }
  expect(await ui.find({ type: 'Text', text: /^Your Claude app has not made the switch yet/ })).toBeDefined()
  expect(w.toasts).toHaveLength(1)
  // The app allows it again.
  app.find('a')!.refuseModel = ''
  for (let m = 0; m < 5; m++) {
    await w.clock.advance(60000)
    await settle()
    expect(await hurryShown(ui, 'a')).toBe(true)
  }
  expect(app.find('a')).toMatchObject({ model: OPUS, fast: true })
  expect(await ui.find({ type: 'Text', text: /^Your Claude app has not made the switch yet/ })).toBeUndefined()
  expect(w.toasts).toHaveLength(1)
  await ui.unmount()
})

test('Back to recommended: off for good, even when an older list or an older panel still says Hurry', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'u', isRunning: true, model: OPUS, fast: true, events: WORKING }])
  const mark = { model: OPUS, at: NOW - 5000 }
  const before = row('u', { speed: speed(OPUS, 'on'), fable: tip('sonnet', 'This work is routine.'), hurry: mark })
  const w = world(on, { app, store: { 'shared-snapshot': shared([before]), 'latest-code': CODE, 'hurry:u': mark, hurry: { u: mark } } })
  const ui = await start($)
  await until(ui, { key: 'hurry-off-u' })
  await ui.press({ key: 'hurry-off-u' })
  await until(ui, { key: 'hurry-on-u' })
  await settle()
  expect(w.store.get('hurry:u')).toMatchObject({ off: true })
  expect(w.store.get('hurry')).toEqual({})
  expect(w.sets('fast', 'u')).toHaveLength(1)
  expect(w.sets('fast', 'u')[0]).toMatchObject({ enabled: false })
  // Straight back to the recommended model.
  expect(w.sets('model', 'u')).toHaveLength(1)
  expect(w.sets('model', 'u')[0]).toMatchObject({ model: SONNET })
  expect(app.find('u')).toMatchObject({ model: SONNET, fast: false })

  // A panel on the older code writes its old Hurry list back, and shares a list made before the press.
  w.store.set('hurry', { u: mark })
  w.store.set('shared-snapshot', shared([before], { checkedAt: NOW + 1, rev: NOW + 9000 }))
  for (let m = 0; m < 8; m++) {
    await w.clock.advance(m === 0 ? 20000 : 60000)
    await settle()
    expect(await ui.find({ key: 'hurry-off-u' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: '🚀 Hurry is on' })).toBeUndefined()
  }
  expect(w.sets('model', 'u').filter(c => c.model === OPUS)).toHaveLength(0)
  expect(w.sets('fast', 'u').filter(c => c.enabled === true)).toHaveLength(0)
  expect(app.find('u')).toMatchObject({ model: SONNET, fast: false })
  await ui.unmount()
})

test('Hurry pressed in another panel shows here, and its Back to recommended does too', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'b', isRunning: true, model: SONNET, events: WORKING }])
  const plain = row('b', { speed: speed(SONNET) })
  const w = world(on, { app, store: { 'shared-snapshot': shared([plain]), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'hurry-on-b' })
  // The other panel: mark saved, session switched, its list shared.
  w.store.set('hurry:b', { model: OPUS, at: NOW + 1000 })
  Object.assign(app.find('b')!, { model: OPUS, fast: true })
  w.store.set('shared-snapshot', shared([row('b', { speed: speed(OPUS, 'on'), hurry: { model: OPUS, at: NOW + 1000 } })], { rev: NOW + 1000 }))
  await w.clock.advance(20000)
  await until(ui, { key: 'hurry-off-b' })
  expect(await hurryShown(ui, 'b')).toBe(true)
  // A third panel's list, made before that click, changes nothing.
  w.store.set('shared-snapshot', shared([plain], { rev: NOW + 30000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await hurryShown(ui, 'b')).toBe(true)
  // This panel had nothing to switch.
  expect(w.sets('model').map(c => c.model)).toEqual([])
  expect(w.sets('fast').map(c => c.enabled)).toEqual([])

  // The other panel: Back to recommended. Its list still on its way says Hurry.
  w.store.set('hurry:b', { off: true, at: NOW + 50000 })
  Object.assign(app.find('b')!, { model: SONNET, fast: false })
  w.store.set('shared-snapshot', shared([row('b', { speed: speed(SONNET), hurry: { model: OPUS, at: NOW + 1000 } })], { rev: NOW + 50000 }))
  await w.clock.advance(20000)
  await until(ui, { key: 'hurry-on-b' })
  for (let m = 0; m < 5; m++) {
    await w.clock.advance(60000)
    await settle()
    expect(await ui.find({ key: 'hurry-off-b' })).toBeUndefined()
  }
  // This panel never put it back in Hurry.
  expect(w.sets('fast').map(c => c.enabled)).toEqual([])
  expect(app.find('b')!.fast).toBe(false)
  await ui.unmount()
})

test('two presses in a row switch the session once', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: true, model: SONNET, events: WORKING }])
  const w = world(on, { app, store: { 'shared-snapshot': shared([row('a', { speed: speed(SONNET) })]), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'hurry-on-a' })
  await Promise.all([ui.press({ key: 'hurry-on-a' }), ui.press({ key: 'hurry-on-a' }).catch(() => undefined)])
  await until(ui, { key: 'hurry-off-a' })
  await settle()
  expect(w.sets('model', 'a')).toHaveLength(1)
  expect(w.sets('fast', 'a')).toHaveLength(1)
  expect(await hurryShown(ui, 'a')).toBe(true)
  expect(app.find('a')).toMatchObject({ model: OPUS, fast: true })
  await ui.unmount()
})

test('an older copy of the panel says so and switches nothing by itself', SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'f', isRunning: true, model: OPUS, events: WORKING }, { id: 'u', isRunning: true, model: SONNET, events: WORKING }])
  const rows = [row('f', { speed: speed(OPUS), fable: tip('fable', 'This step plans the site design.') }), row('u', { speed: speed(SONNET), hurry: { model: OPUS, at: NOW } })]
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows), 'latest-code': { v: CODE + 1, at: NOW }, 'hurry:u': { model: OPUS, at: NOW } } })
  const ui = await start($)
  await until(ui, { type: 'Text', text: /^This panel is an older copy/ })
  for (let m = 0; m < 4; m++) {
    await w.clock.advance(60000)
    await settle()
  }
  expect(await ui.find({ type: 'Text', text: /^This panel is an older copy/ })).toBeDefined()
  expect(w.sets('model')).toHaveLength(0)
  expect(w.sets('fast')).toHaveLength(0)
  // It never overwrites the newer panels' list or version.
  expect(w.store.get('latest-code')).toMatchObject({ v: CODE + 1 })
  await ui.unmount()
})

test("a store that can't be read never counts as 'no Hurry'", async () => {
  const I = internals as any
  const mark = { model: OPUS, at: NOW }
  const data: Record<string, unknown> = { 'hurry:u': mark, hurry: { old: mark }, 'hurry:x': { off: true, at: NOW } }
  let isBroken = false
  const fake = {
    store: {
      keys: async () => {
        if (isBroken) throw new Error('store unreadable')
        return Object.keys(data)
      },
      get: async (k: string) => {
        if (isBroken) throw new Error('store unreadable')
        return data[k]
      },
    },
  }
  await I.loadMarks(fake)
  expect(I.hurryOf('u')).toMatchObject({ model: OPUS })
  // A session put in Hurry before the marks moved to their own keys still counts.
  expect(I.hurryOf('old')).toMatchObject({ model: OPUS })
  expect(I.hurryOf('x')).toBeUndefined()
  // The store stops answering: what was known stays, on the card too.
  isBroken = true
  await I.loadMarks(fake)
  expect(I.hurryOf('u')).toMatchObject({ model: OPUS })
  const shown = I.stamp([row('u', {}), row('x', { hurry: mark })])
  expect(shown[0].hurry).toMatchObject({ model: OPUS })
  expect(shown[1].hurry).toBeUndefined()
  // It answers again, and "Back to recommended" was pressed meanwhile.
  isBroken = false
  data['hurry:u'] = { off: true, at: NOW + 1 }
  await I.loadMarks(fake)
  expect(I.hurryOf('u')).toBeUndefined()
})
