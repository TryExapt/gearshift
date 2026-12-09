// v65 On hold: an independent reviewer's tests. Each one is a case the feature's
// own tests (hold.test.tsx) leave out. Tests named "BUG:" fail on purpose until
// hooks/register.tsx is fixed; the others describe what happens today.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { ALL_ON, CODE, NOW, OPUS, PANE, SONNET, fakeApp, min, pause, row, shared, speed, start, until, world } from './world'

const SLOW = { timeoutMs: 30000, options: ALL_ON }
const settle = async () => {
  for (let i = 0; i < 8; i++) await pause()
}
const toastSaid = async (w: any, re: RegExp) => {
  for (let i = 0; i < 60 && !w.toasts.some((t: string) => re.test(t)); i++) await pause()
  return w.toasts.find((t: string) => re.test(t))
}
const iso = (ms: number) => new Date(ms).toISOString()
const WAITING = (who: string) => `[user] go\n[assistant] ## What we did\n- Emailed the steps.\n\n## What's left\n**For you:** Nothing right now.\n**Waiting on others:** ${who}.\n\n⏳ Not yet: waiting on ${who}`
const ASKS = "[user] go\n[assistant] ## What's left\n**For you:** Pick the logo.\n\n⏳ Not yet: waiting on you"
const waits = (id: string, who = 'Sam', over: Record<string, unknown> = {}) =>
  row(id, { isRunning: false, bucket: 'working', status: '⏳ Not yet: waiting on ' + who, hasRecap: true, forYou: 'Nothing right now.', progress: undefined, ...over })
const widget = async ($: any) => {
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'widget' }, surface: 'terminal' })
  const t = (await until(ui, { type: 'Text', text: /working ·/ }))?.text
  await ui.unmount()
  return String(t)
}
const holdLine = async (ui: any) => (await ui.find({ type: 'Text', text: /On hold \(/ }))?.text
const minutes = async (w: any, n: number) => {
  for (let i = 0; i < n; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
}

// ---------- no engine: stamp, sortOut, holdState ----------

test('review: stamp drops stale hold flags a list came with, and odd holdAt values never count', async () => {
  // Nothing has loaded the marks in this test: rows keep the mark they came with.
  const base = waits('q', 'Sam', { lastActivityAt: iso(NOW - 5 * 60000) })
  const s = (over: Record<string, unknown>) => I.stamp([{ ...base, ...over } as any])[0] as any
  // isHold / holdEnded without a holdAt are leftovers: dropped.
  expect(s({ isHold: true }).isHold).toBeUndefined()
  expect(s({ holdEnded: true }).holdEnded).toBeUndefined()
  // A good mark is kept and worked out again from the times.
  expect(s({ holdAt: NOW })).toMatchObject({ isHold: true, holdAt: NOW })
  expect(s({ holdAt: NOW - 3600000, isHold: true })).toMatchObject({ holdEnded: true, holdAt: NOW - 3600000 })
  expect(s({ holdAt: NOW - 3600000, isHold: true }).isHold).toBeUndefined()
  // Running: never on hold, whatever the list said.
  expect(s({ holdAt: NOW, isHold: true, isRunning: true }).isHold).toBeUndefined()
  // Archived: neither.
  const arch = s({ holdAt: NOW, isHold: true, isArchived: true })
  expect(arch.isHold).toBeUndefined()
  expect(arch.holdEnded).toBeUndefined()
  expect(arch.holdAt).toBeUndefined()
  // Values that are not a time.
  for (const bad of ['123', null, Number.NaN, Infinity, -Infinity, {}, true]) {
    const out = s({ holdAt: bad })
    expect(out.isHold).toBeUndefined()
    expect(out.holdEnded).toBeUndefined()
  }
  // The row is not changed in place.
  const before = { ...base, holdAt: NOW } as any
  I.stamp([before])
  expect(before.isHold).toBeUndefined()
})

test('review: sortOut with holds: side sessions, pinned, a finished one, scheduled titles, and odd times', async () => {
  const rows = [
    row('parent', {}),
    // A side session on hold: out of the work list like any other.
    waits('side', 'Sam', { parentId: 'parent', isHold: true, holdAt: NOW - 10 }),
    // Pinned and on hold: on hold.
    waits('pin', 'Alex', { isPinned: true, isHold: true, holdAt: NOW - 20 }),
    // Finished and on hold (a mark from the store): not counted as ready to archive.
    row('fin', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, isHold: true, holdAt: NOW - 30 }),
    // No holdAt at all (should not happen): still listed, first.
    waits('noat', 'Jordan', { isHold: true }),
    // Three runs with one title make it a scheduled task; one of them is on hold.
    waits('s1', 'Google', { title: 'Morning scan' }),
    waits('s2', 'Google', { title: 'Morning scan' }),
    waits('s3', 'Google', { title: 'Morning scan', isHold: true, holdAt: NOW - 40 }),
    // Unreadable time and on hold.
    waits('odd', 'Riley', { lastActivityAt: '', isHold: true, holdAt: NOW - 50 }),
  ] as any[]
  const v = I.sortOut(rows, NOW, [])
  expect(v.holds.map(r => r.id)).toEqual(['noat', 'odd', 's3', 'fin', 'pin', 'side'])
  expect(v.work.map(r => r.id)).toEqual(['parent'])
  expect(v.work.filter(r => r.bucket === 'done').length).toBe(0)
  // The two runs left are still grouped as automatic (the held one counts toward "3 with one title").
  expect(v.autos.map(a => `${a.title} x${a.runs.length}`)).toEqual(['Morning scan x2'])
  expect(v.older.length).toBe(0)
})

test('review: holdState with clocks that disagree', async () => {
  const r = (t: number, over: Record<string, unknown> = {}) => ({ lastActivityAt: iso(t), isRunning: false, isArchived: false, ...over })
  // The hold was stamped by a clock an hour ahead: real news in the next hour does not end it.
  expect(I.holdState(r(NOW + 5 * 60000), NOW + 3600000)).toBe('on')
  // ...only Claude running does, and only while it runs.
  expect(I.holdState(r(NOW + 5 * 60000, { isRunning: true }), NOW + 3600000)).toBe('ended')
  // A mark from 1970 (0) or before is not a time: not a hold at all.
  expect(I.holdState(r(NOW), 0)).toBe('')
  expect(I.holdState(r(NOW), -5)).toBe('')
})

// ---------- BUGS (these fail until register.tsx is fixed) ----------

test('BUG: Claude asks the user something within a minute of the On hold click -> the question must not stay hidden under on hold', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  // 40 seconds later the session has a new reply that asks the user something
  // (it was already answering when the list was read, or Sam's reply landed).
  const q = app.find('q')!
  q.events = ASKS
  q.lastActivityAt = iso(NOW + 40_000)
  await minutes(w, 3)
  // It needs the user, so it must be a card again.
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  expect(await widget($)).toMatch(/^1 working/)
  await ui.unmount()
})

test('BUG: a session seen running right after the click comes back, and must not slip back on hold when that short reply ends', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  const q = app.find('q')!
  // Claude starts answering 10 s after the click...
  q.isRunning = true
  q.lastActivityAt = iso(NOW + 10_000)
  await ui.press({ key: 'refresh' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  // ...and is done 45 s after the click, asking the user something.
  q.isRunning = false
  q.events = ASKS
  q.lastActivityAt = iso(NOW + 45_000)
  await minutes(w, 2)
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  await ui.unmount()
})

test('BUG: "Back from On hold" is a note for the day it came back, not for every later day the session is used', SLOW, async ($, on) => {
  // Put on hold 10 days ago; it came back days ago and the user has worked in it since.
  const rows = [row('e', { title: 'Long project', lastActivityAt: iso(NOW - 60000) }), row('a', {})]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:e': { on: false, at: NOW - 8 * 86400000, endedAt: NOW - 8 * 86400000 } } })
  const ui = await start($)
  await until(ui, { key: 'card-e' })
  await settle()
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  await ui.unmount()
})

test('BUG: a hold mark with an impossible time in the store must not blank the panel', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:q': { on: true, at: 1e17 } } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await settle()
  // Opening the list of sessions on hold still draws the panel.
  await ui.press({ key: 'tile-btn-hold' })
  await settle()
  expect(await until(ui, { type: 'Text', text: 'Gearshift' })).toBeDefined()
  expect(await ui.find({ key: 'show-all' })).toBeDefined()
  await ui.unmount()
})

test('BUG: a hold mark whose time is null, true or "" is not a hold (no "Back from On hold" on a session never parked)', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('n1'), waits('n2'), waits('n3')]
  world(on, {
    store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:n1': { on: true, at: null }, 'hold:n2': { on: true, at: true }, 'hold:n3': { on: true, at: '' } },
  })
  const ui = await start($)
  await until(ui, { key: 'card-n1' })
  await settle()
  expect((await ui.findAll({ type: 'Text', text: /^Back from On hold/ })).length).toBe(0)
  await ui.unmount()
})

test('BUG: archived from the on hold list, then un-archived in the Claude app itself -> back in the work list, same as Bring back in the panel', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-arch-q' })
  await ui.press({ key: 'hold-arch-q' })
  expect(await toastSaid(w, /^Archived\.$/)).toBe('Archived.')
  await settle()
  // The user brings it back with the app's own sidebar, not the panel.
  app.find('q')!.isArchived = false
  await minutes(w, 2)
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  await ui.unmount()
})

test('BUG: On hold and Ideas pressed at the same moment -> the session lands in exactly one of them', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await Promise.all([ui.press({ key: 'hold-q' }), ui.press({ key: 'idea-q' })])
  await settle()
  await settle()
  const isHold = (w.store.get('hold:q') as any)?.on === true
  const isIdea = (w.store.get('idea:q') as any)?.on === true
  expect([isHold, isIdea].filter(Boolean).length).toBe(1)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

// ---------- two panels, the store, and marks not loaded ----------

test('review: the store refuses the write -> the card stays, it says so, and the next press works', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  const flag = { fail: false }
  // The kit takes one handler per event, so the world's own store.set is wrapped.
  const on2 = (name: string, h: any) =>
    name === 'store.set'
      ? on(name, (a: unknown, e: any) => {
          if (flag.fail && String(e.key).startsWith('hold:')) throw new Error('the store is full')
          return h(a, e)
        })
      : on(name, h)
  const w = world(on2, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  flag.fail = true
  await ui.press({ key: 'hold-q' })
  expect(await toastSaid(w, /^Couldn't move that session/)).toMatch(/^Couldn't move that session: /)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  expect(w.store.get('hold:q')).toBeUndefined()
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  expect(w.toasts.some((t: string) => /is on hold/.test(t))).toBe(false)
  // Still a card after the next look (the failed click left nothing behind).
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  flag.fail = false
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  expect(w.store.get('hold:q')).toMatchObject({ on: true })
  // Bring back refused: it stays on hold and says so.
  flag.fail = true
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await ui.press({ key: 'hold-back-q' })
  expect(await toastSaid(w, /^Couldn't move that session/)).toBeDefined()
  await settle()
  expect(await ui.find({ key: 'hold-back-q' })).toBeDefined()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

test('review: two panels: an older "brought back" mark never undoes this panel\'s click; a newer one does', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await w.clock.advance(5000)
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  const mine = (w.store.get('hold:q') as any).at
  // Another panel's "bring back" from before this click lands late in the store.
  w.store.set('hold:q', { on: false, at: mine - 2000 })
  w.store.set('shared-snapshot', shared(rows, { rev: mine + 1000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
  // A bring back made after the click, in the other panel: this panel follows.
  w.store.set('hold:q', { on: false, at: mine + 30000 })
  w.store.set('shared-snapshot', shared(rows, { rev: mine + 40000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  // Brought back by hand: no "Back from On hold" note.
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  await ui.unmount()
})

test('review: the store keys cannot be read: a list that came with holds keeps them, and both buttons still work', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q', 'Sam', { isHold: true, holdAt: NOW - 3600000, lastActivityAt: iso(NOW - 2 * 3600000) }), waits('z', 'Alex')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:q': { on: true, at: NOW - 3600000 } } })
  w.flags.failStore = true
  const ui = await start($)
  await until(ui, { key: 'card-z' })
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
  // Put another one on hold while the marks can't be read.
  await ui.press({ key: 'hold-z' })
  await until(ui, { key: 'card-z' }, false)
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (2)')
  // A list from another panel (it kept the same marks): nothing changes.
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-z' })).toBeUndefined()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  // Bring the first one back.
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await ui.press({ key: 'hold-back-q' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: false })
  // The store reads again: everything matches it.
  w.flags.failStore = false
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 60000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeDefined()
  expect(await ui.find({ key: 'card-z' })).toBeUndefined()
  expect(await holdLine(ui)).toMatch(/On hold \(1\)/)
  await ui.unmount()
})

test('BUG: the store keys cannot be read while the panel builds its own list -> a session on hold is not shown as working again', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(120)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const rows = [row('a', {}), waits('q', 'Sam', { isHold: true, holdAt: NOW - 3600000, lastActivityAt: iso(min(120)) })]
  // The shared list is old, so this panel builds a fresh one from the app.
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows, { checkedAt: NOW - 10 * 60000 }), 'latest-code': CODE, 'hold:q': { on: true, at: NOW - 3600000 } } })
  w.flags.failStore = true
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await minutes(w, 2)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

// ---------- automatic actions ----------

test('review: after a quit, a session on hold that was cut off is not restarted; one not on hold is', SLOW, async ($, on) => {
  const CUT = '[user] build it\n[assistant] (called Bash)\n[result] ok'
  const app = fakeApp([
    { id: 'held', title: 'Parked', events: CUT, lastActivityAt: iso(min(20)) },
    { id: 'free', title: 'Not parked', events: CUT, lastActivityAt: iso(min(20)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  // "When did Claude start?" is asked one way on Windows (a date) and another on
  // Mac and Linux (ps: how long the app has run). Both answers say 5 minutes ago.
  const PS = '      05:00 /Applications/Claude.app/Contents/MacOS/Claude' + String.fromCharCode(10) + '      05:00 /opt/Claude/claude'
  on('process.run', (_: unknown, e: any) => ({ value: { stdout: JSON.stringify(e).includes('etime') ? PS : iso(min(5)), stderr: '', exitCode: 0, code: 0 } }) as any)
  const w = world(on, { app, store: { 'latest-code': CODE, 'hold:held': { on: true, at: min(15) } } })
  const ui = await start($)
  await until(ui, { key: 'card-free' })
  for (let i = 0; i < 4; i++) {
    await w.clock.advance(2000)
    await settle()
  }
  const sent = () => w.calls.filter(c => /send_message$/.test(String(c.tool))).map(c => c.session_id)
  expect(sent()).toEqual(['free'])
  await ui.unmount()
})

test('review: a session in Hurry put on hold: left alone while parked (no switches that could wake it), Hurry kept for when it comes back', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)), model: SONNET },
    { id: 'p', title: 'Plain parked', events: WAITING('Alex'), lastActivityAt: iso(min(30)), model: SONNET },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, {
    app,
    store: { 'latest-code': CODE, 'hurry:q': { model: OPUS, at: NOW - 7200000 }, 'hold:q': { on: true, at: NOW - 600000 }, 'hold:p': { on: true, at: NOW - 600000 } },
  })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await minutes(w, 3)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (2)')
  // v65 fix: parked means left alone, Hurry upkeep included.
  expect(w.sets('model', 'q')).toHaveLength(0)
  expect(w.sets('fast', 'q')).toHaveLength(0)
  // A parked session without Hurry is never touched.
  expect(w.sets('model', 'p')).toHaveLength(0)
  expect(w.sets('fast', 'p')).toHaveLength(0)
  expect(w.store.get('hurry:q')).toMatchObject({ model: OPUS })
  await ui.unmount()
})

test('review: the automatic model switch leaves a parked session alone, and picks it up again once the hold has ended', SLOW, async ($, on) => {
  const tip = { step: 'Pick the logo.', isGood: false, pick: 'opus', why: 'This work is normal building.' }
  const need = (id: string, over: Record<string, unknown> = {}) =>
    row(id, { isRunning: false, bucket: 'needs', forYou: 'Pick the logo.', status: '⏳ Not yet: waiting on you', hasRecap: true, progress: undefined, speed: speed(SONNET), fable: tip, ...over })
  const rows = [row('a', {}), need('held'), need('ended'), need('free')]
  const w = world(on, {
    store: {
      'shared-snapshot': shared(rows),
      'latest-code': CODE,
      'hold:held': { on: true, at: NOW },
      // Put on hold an hour ago, news since: the hold has ended.
      'hold:ended': { on: true, at: NOW - 3600000 },
    },
  })
  const ui = await start($)
  await until(ui, { key: 'card-free' })
  await minutes(w, 2)
  expect(w.sets('model', 'held')).toHaveLength(0)
  expect(w.sets('model', 'free').length).toBeGreaterThan(0)
  expect(w.sets('model', 'ended').length).toBeGreaterThan(0)
  await ui.unmount()
})

test('review: sessions on hold cost nothing: no AI reads and no calls into them while they sit there', SLOW, async ($, on) => {
  const TALK = '[user] go\n[assistant] I sent Sam the steps and will carry on when he answers.'
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: TALK, lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE }, model: () => ({ isAnswered: true, text: '{"bucket":"working","pick":"sonnet","why":"This work is waiting.","minutes":5,"steps":1}' }) })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await minutes(w, 2)
  // Not running, so the button holds it whatever the quick AI read sorted it as.
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  await minutes(w, 1)
  const about = () => w.modelCalls.filter((c: any) => JSON.stringify(c).includes('Sam')).length
  const ai = about()
  const into = () => w.calls.filter(c => c.session_id === 'q' && /list_events|set_session|send_message/.test(String(c.tool))).length
  const before = into()
  await minutes(w, 6)
  expect(about()).toBe(ai)
  expect(into()).toBe(before)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

test('review: a session on hold gets new activity whose messages cannot be read: it comes back (never hidden), and the header says one could not be read', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const flag = { fail: false }
  const inner = app.handle
  const wrapped = { ...app, handle: (e: any) => {
    if (flag.fail && String(e.tool).endsWith('list_events') && e.session_id === 'q') throw new Error('timed out')
    return inner(e)
  } }
  const w = world(on, { app: wrapped, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  // A new time on the session forces a fresh read, which fails. Something new happened, so it comes back.
  flag.fail = true
  app.find('q')!.lastActivityAt = iso(NOW + 30_000)
  await minutes(w, 2)
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(await holdLine(ui)).toBeUndefined()
  expect((await until(ui, { type: 'Text', text: /^Couldn't read/ }))?.text).toBe("Couldn't read 1 session")
  await ui.unmount()
})

// ---------- archive, tidy ----------

test('review: archived outside the panel while on hold: just archived, its mark is tidied away, and it returns as a normal card', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)), isArchived: true },
    { id: 'k', title: 'Still parked', events: WAITING('Jordan'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE, 'hold:q': { on: true, at: min(10) }, 'hold:k': { on: true, at: min(10) }, 'hold:gone': { on: true, at: min(10) } } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await minutes(w, 1)
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
  // The first full look tidies the store: the archived one's mark is gone; the others stay
  // (a session missing from the list is never forgotten on a guess).
  expect(w.store.get('hold:q')).toBeUndefined()
  expect(w.store.get('hold:k')).toMatchObject({ on: true })
  expect(w.store.get('hold:gone')).toMatchObject({ on: true })
  app.find('q')!.isArchived = false
  await minutes(w, 2)
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  await ui.unmount()
})

// ---------- what is drawn ----------

test('review: wide panel, phone and terminal all draw the button, the count and the list; the filter view works on each', SLOW, async ($, on) => {
  const rows = [
    row('a', {}),
    row('n', { isRunning: false, bucket: 'needs', forYou: 'Pick a name.', status: '⏳ Not yet: waiting on you', progress: undefined }),
    waits('q', 'Sam', { isPinned: true, link: 'claude://claude.ai/epitaxy/local_q' }),
    waits('s', 'Alex', { parentId: 'a' }),
    waits('h', 'Jordan', { link: 'claude://claude.ai/epitaxy/local_h', lastActivityAt: iso(NOW - 4 * 3600000) }),
  ]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:h': { on: true, at: NOW - 3 * 3600000 } } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const views: [string, any][] = [
    ['wide', { ...PANE, props: { ...PANE.props, bodyColumns: 120 }, surface: 'desktop' }],
    ['narrow', { ...PANE, props: { ...PANE.props, bodyColumns: 30 }, surface: 'desktop' }],
    ['phone', { ...PANE, props: { ...PANE.props, bodyColumns: 40 }, surface: 'mobile' }],
    ['terminal', { ...PANE, surface: 'terminal' }],
  ]
  for (const [name, spec] of views) {
    const ui = await $.ui.mount(spec)
    await until(ui, { key: 'card-q' })
    await until(ui, { key: 'toggle-hold' })
    for (const id of ['n', 'q', 's']) expect([name, id, (await ui.find({ key: 'hold-' + id })) !== undefined]).toEqual([name, id, true])
    // Claude is working in 'a': no button (a hold would end at once).
    expect(await ui.find({ key: 'hold-a' })).toBeUndefined()
    expect(await ui.find({ key: 'card-h' })).toBeUndefined()
    expect(await ui.find({ key: 'tile-btn-hold' })).toBeDefined()
    expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
    await ui.press({ key: 'tile-btn-hold' })
    await until(ui, { key: 'hold-back-h' })
    expect((await ui.find({ type: 'Text', text: /put on hold/ }))?.text).toBe('Waiting on Jordan · put on hold 3 hours ago')
    expect(await ui.find({ key: 'hold-arch-h' })).toBeDefined()
    expect(await ui.find({ key: 'card-q' })).toBeUndefined()
    await ui.press({ key: 'show-all' })
    await until(ui, { key: 'card-q' })
    await ui.unmount()
  }
})

test('review: a pinned card and a side session go on hold and come back like any other', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q', 'Sam', { isPinned: true }), waits('s', 'Alex', { parentId: 'a' })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-s' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  await ui.press({ key: 'hold-s' })
  await until(ui, { key: 'card-s' }, false)
  expect(await widget($)).toBe('1 working · 0 ready to archive · 2 on hold')
  expect(w.store.get('hold:s')).toMatchObject({ on: true })
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-s' })
  await ui.press({ key: 'hold-back-s' })
  expect(await until(ui, { key: 'card-s' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^Side session of/ }))?.text).toBe('Side session of Session a')
  await ui.unmount()
})

test('review: looking at "on hold" when the last one wakes by itself: the list says it is empty and Show all leads to the card', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  await ui.press({ key: 'tile-btn-hold' })
  await until(ui, { key: 'hold-back-q' })
  const q = app.find('q')!
  q.events = ASKS
  q.lastActivityAt = iso(NOW + 5 * 60000)
  await minutes(w, 6)
  // Still on the "on hold" view: it is empty now and says so.
  expect(await ui.find({ key: 'hold-back-q' })).toBeUndefined()
  expect((await until(ui, { type: 'Text', text: /^Nothing on hold/ }))?.text).toMatch(/^Nothing on hold\./)
  expect((await ui.find({ type: 'Text', text: /^Showing only:/ }))?.text).toBe('Showing only: sessions on hold')
  // The widget shows it needs the user, so the wake is not missed from the glance.
  const wd = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'widget' }, surface: 'terminal' })
  expect((await until(wd, { type: 'Text', text: /need/ }))?.text).toBe('1 needs you')
  await wd.unmount()
  await ui.press({ key: 'show-all' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(await ui.find({ key: 'go-q' })).toBeDefined()
  await ui.unmount()
})

test('review: On hold pressed twice quickly, and Bring back pressed twice quickly: one clear result each time', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await Promise.all([ui.press({ key: 'hold-q' }), ui.press({ key: 'hold-q' }).catch(() => undefined)])
  await until(ui, { key: 'card-q' }, false)
  await settle()
  expect(w.store.get('hold:q')).toMatchObject({ on: true })
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await Promise.all([ui.press({ key: 'hold-back-q' }), ui.press({ key: 'hold-back-q' }).catch(() => undefined)])
  await until(ui, { key: 'card-q' })
  await settle()
  expect(w.store.get('hold:q')).toMatchObject({ on: false })
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  expect(await widget($)).toBe('2 working · 0 ready to archive')
  await ui.unmount()
})

test('review: Ideas "Bring back" after a hold: the session returns as a plain card (no hold, no note)', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  // The on hold list has no Ideas button, so: bring back, then Ideas, then back from Ideas.
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await ui.press({ key: 'hold-back-q' })
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'idea-q' })
  await until(ui, { key: 'card-q' }, false)
  await ui.press({ key: 'toggle-ideas' })
  await until(ui, { key: 'idea-back-q' })
  await ui.press({ key: 'idea-back-q' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: false })
  expect(w.store.get('idea:q')).toMatchObject({ on: false })
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  await ui.unmount()
})

test('review: demo mode: real holds are not shown or changed, the on hold view is empty, and they are back after demo off', { timeoutMs: 30000 }, async ($, on) => {
  const app = fakeApp([
    { id: 'real1', title: 'A real client project', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'real2', title: 'Other real work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE, 'hold:real1': { on: true, at: min(10) } } })
  const ui = await start($)
  await until(ui, { key: 'card-real2' })
  expect(await ui.find({ key: 'card-real1' })).toBeUndefined()
  await $.command.run({ command: 'gearshift', args: 'demo' } as any)
  await until(ui, { key: 'card-demo-fix' })
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  await ui.press({ key: 'tile-btn-hold' })
  expect((await until(ui, { type: 'Text', text: /^Nothing on hold/ }))?.text).toMatch(/^Nothing on hold\./)
  await ui.press({ key: 'show-all' })
  await until(ui, { key: 'card-demo-fix' })
  // Every demo card that offers the button only says "demo".
  const before = JSON.stringify([...w.store.entries()].filter(([k]) => k.startsWith('hold:') || k.startsWith('idea:')))
  for (const b of await ui.findAll({ type: 'Button' })) {
    const k = String((b as any).key ?? '')
    if (k.startsWith('hold-')) await ui.press({ key: k })
  }
  await settle()
  expect(JSON.stringify([...w.store.entries()].filter(([k]) => k.startsWith('hold:') || k.startsWith('idea:')))).toBe(before)
  expect(w.calls.some(c => /archive_session|send_message|set_session/.test(String(c.tool)))).toBe(false)
  await $.command.run({ command: 'gearshift', args: 'demo off' } as any)
  await until(ui, { key: 'card-real2' })
  await settle()
  expect(await ui.find({ key: 'card-real1' })).toBeUndefined()
  expect(await holdLine(ui)).toBe('▸ ⏸ On hold (1)')
  expect(w.store.get('hold:real1')).toMatchObject({ on: true })
  await ui.unmount()
})

// ---------- second pass: the fixes (seen, settleHolds, endedAt) ----------

test('review2: a hold ending by itself must not overwrite a new On hold click another panel made a moment earlier', SLOW, async ($, on) => {
  const S1 = iso(NOW - 2 * 3600000)
  const S2 = iso(NOW - 10 * 60000)
  // "q" was on hold; the client answered (activity S2). Another panel already showed that,
  // and the user put it on hold again there (seen S2) while this panel was reading its marks.
  const rows = [row('a', {}), waits('q', 'Sam', { lastActivityAt: S2 })]
  let w: any
  let isDone = false
  let isArmed = false
  const on2 = (name: string, h: any) =>
    name === 'store.get'
      ? on(name, (a: unknown, e: any) => {
          const out = h(a, e)
          if (isArmed && !isDone && e.key === 'hold:q' && w) {
            isDone = true
            w.store.set('hold:q', { on: true, at: NOW, seen: S2 })
          }
          return out
        })
      : on(name, h)
  w = world(on2, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:q': { on: true, at: NOW - 3600000, seen: S2 } } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await settle()
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  // From here: the mark this panel reads next is the old one (seen S1), and the other
  // panel's new click lands right after that read, before this panel writes the end.
  w.store.set('hold:q', { on: true, at: NOW - 3600000, seen: S1 })
  isArmed = true
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 2000 }))
  await w.clock.advance(20000)
  await settle()
  await settle()
  expect(isDone).toBe(true)
  // The newer click is still the one in the store, and the session is on hold after the next look.
  expect(w.store.get('hold:q')).toMatchObject({ on: true, seen: S2 })
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 50000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

test('BUG2: a list from another panel that still says "running" (read before the session stopped) must not end the hold for good', SLOW, async ($, on) => {
  const L = iso(NOW - 5 * 60000)
  const rows = [row('a', {}), waits('q', 'Sam', { lastActivityAt: L })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  // A slower panel finishes its look: it listed "q" while Claude was still in it,
  // before this panel's own (not running) list. Same last activity: nothing new.
  const stale = [row('a', {}), waits('q', 'Sam', { lastActivityAt: L, isRunning: true })]
  w.store.set('shared-snapshot', shared(stale, { checkedAt: NOW + 1000, rev: NOW + 1000 }))
  await w.clock.advance(20000)
  await settle()
  // The next list is right again: not running, same last activity as when the user pressed.
  w.store.set('shared-snapshot', shared(rows, { checkedAt: NOW + 25000, rev: NOW + 25000 }))
  await w.clock.advance(20000)
  await settle()
  expect(w.store.get('hold:q')).toMatchObject({ on: true })
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})

test('BUG2: news that arrived over a day ago while Claude was closed still gets the "Back from On hold" note when the panel first shows it', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: ASKS, lastActivityAt: iso(NOW - 30 * 3600000) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  world(on, { app, store: { 'latest-code': CODE, 'hold:q': { on: true, at: NOW - 5 * 86400000, seen: iso(NOW - 6 * 86400000) } } })
  const ui = await start($)
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  await settle()
  await settle()
  expect((await ui.find({ type: 'Text', text: /^Back from On hold/ }))?.text).toMatch(/^Back from On hold/)
  await ui.unmount()
})

test('review2: seen: the same time is on hold, an older list is no news, a newer or unreadable-seen one ends it, and a mark without seen keeps the minute rule', async () => {
  const S = iso(NOW - 10 * 60000)
  const r = (t: string, over: Record<string, unknown> = {}) => ({ lastActivityAt: t, isRunning: false, isArchived: false, ...over })
  expect(I.holdState(r(S), NOW, S)).toBe('on')
  expect(I.holdState(r(iso(NOW - 20 * 60000)), NOW, S)).toBe('on')
  expect(I.holdState(r(iso(NOW - 10 * 60000 + 1)), NOW, S)).toBe('ended')
  // The same moment written another way is still the same moment.
  expect(I.holdState(r(S.replace('.000Z', 'Z')), NOW, S)).toBe('on')
  expect(I.holdState(r(S, { isRunning: true }), NOW, S)).toBe('ended')
  expect(I.holdState(r(S, { isArchived: true }), NOW, S)).toBe('')
  expect(I.holdState(r(''), NOW, S)).toBe('on')
  expect(I.holdState(r(S), NOW, '')).toBe('on')
  expect(I.holdState(r(iso(NOW + 61000)), NOW, '')).toBe('ended')
  expect(I.holdState(r(iso(NOW + 61000)), NOW, 42)).toBe('ended')
  for (const bad of [0, -1, 1e17, Number.NaN, '5', null, undefined]) expect(I.holdState(r(S), bad, S)).toBe('')
})

test('review2: this panel\'s own looks never wake a hold: ten minutes of refreshes and shared lists, the mark is untouched', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  const mark = JSON.stringify(w.store.get('hold:q'))
  expect(w.store.get('hold:q')).toMatchObject({ on: true, seen: iso(min(30)) })
  for (let i = 0; i < 10; i++) {
    if (i % 3 === 0) await ui.press({ key: 'refresh' })
    await w.clock.advance(60_000)
    await settle()
  }
  expect(JSON.stringify(w.store.get('hold:q'))).toBe(mark)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  // Bring back by hand: no note, and the mark carries no "ended" time.
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await ui.press({ key: 'hold-back-q' })
  await until(ui, { key: 'card-q' })
  expect((w.store.get('hold:q') as any).endedAt).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  await ui.unmount()
})

test('review2: a hold that ended by itself is written once, shows its note for a day, and a new On hold click starts clean', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  const q = app.find('q')!
  q.events = ASKS
  q.lastActivityAt = iso(NOW + 20_000)
  await minutes(w, 2)
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  const ended = w.store.get('hold:q') as any
  // Ended when the panel noticed (on a later minute), not when the reply landed.
  expect(ended.on).toBe(false)
  expect(ended.endedAt).toBe(ended.at)
  expect(ended.endedAt).toBeGreaterThanOrEqual(NOW + 20_000)
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeDefined()
  // More looks do not write it again.
  await minutes(w, 3)
  expect(w.store.get('hold:q')).toEqual(ended)
  // Odd values in an ended mark never reach the screen as a time.
  w.store.set('hold:q', { on: false, at: ended.at + 1, endedAt: 1e17 })
  await minutes(w, 2)
  expect(await until(ui, { type: 'Text', text: 'Gearshift' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Back from On hold/ })).toBeUndefined()
  // On hold again: held on what the user sees now, and the old end is forgotten.
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  expect(w.store.get('hold:q')).toMatchObject({ on: true, seen: iso(NOW + 20_000) })
  expect((w.store.get('hold:q') as any).endedAt).toBeUndefined()
  await minutes(w, 2)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  await ui.unmount()
})
