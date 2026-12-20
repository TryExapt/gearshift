// v65: On hold. A session that waits on someone else (a client, a reviewer) is
// parked by the user: out of the work list and the counts, one click away under
// "on hold", and back by itself as soon as something new happens in it.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { ALL_ON, CODE, NOW, PANE, fakeApp, min, pause, row, shared, start, until, world } from './world'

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
// A session that waits on a client: not running, nothing for the user.
const waits = (id: string, who = 'Sam', over: Record<string, unknown> = {}) =>
  row(id, { isRunning: false, bucket: 'working', status: '⏳ Not yet: waiting on ' + who, hasRecap: true, forYou: 'Nothing right now.', progress: undefined, ...over })
const widget = async ($: any) => {
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'widget' }, surface: 'terminal' })
  const t = (await until(ui, { type: 'Text', text: /working ·/ }))?.text
  await ui.unmount()
  return String(t)
}

test('hold: when a hold counts, and when something new ends it', async () => {
  const at = NOW
  const r = (over: Record<string, unknown> = {}) => ({ lastActivityAt: iso(NOW - 5 * 60000), isRunning: false, isArchived: false, ...over })
  // No mark: not on hold.
  expect(I.holdState(r(), undefined)).toBe('')
  expect(I.holdState(r(), Number.NaN)).toBe('')
  // Quiet since it was put on hold.
  expect(I.holdState(r(), at)).toBe('on')
  // Activity at the very moment of the click, or within the minute's grace: still on hold.
  expect(I.holdState(r({ lastActivityAt: iso(at) }), at)).toBe('on')
  expect(I.holdState(r({ lastActivityAt: iso(at + 60000) }), at)).toBe('on')
  // Anything later: the hold has ended.
  expect(I.holdState(r({ lastActivityAt: iso(at + 60001) }), at)).toBe('ended')
  expect(I.holdState(r({ lastActivityAt: iso(at + 3 * 86400000) }), at)).toBe('ended')
  // Claude is running in it again, whatever the time says.
  expect(I.holdState(r({ isRunning: true }), at)).toBe('ended')
  // An archived session is just archived.
  expect(I.holdState(r({ isArchived: true }), at)).toBe('')
  expect(I.holdState(r({ isArchived: true, isRunning: true }), at)).toBe('')
  // A time that can't be read never ends a hold on a guess.
  expect(I.holdState(r({ lastActivityAt: '' }), at)).toBe('on')
  expect(I.holdState(r({ lastActivityAt: 'not a date' }), at)).toBe('on')
})

test('hold: sessions on hold leave the work list and every count; longest on hold first', async () => {
  const rows = [
    row('w', {}),
    waits('q'),
    waits('h1', 'Sam', { isHold: true, holdAt: NOW - 1000 }),
    waits('h2', 'Alex', { isHold: true, holdAt: NOW - 9000 }),
    // Waiting on the user and parked anyway: still out of "need you".
    row('h3', { isRunning: false, bucket: 'needs', forYou: 'Pick a name.', isHold: true, holdAt: NOW - 5000 }),
    // Quiet for days and on hold: on hold, not "older".
    waits('h4', 'Jordan', { isHold: true, holdAt: NOW - 20000, lastActivityAt: iso(NOW - 3 * 86400000) }),
    // A scheduled task's run put on hold stays out of Automatic checks too.
    waits('h5', 'Google', { isHold: true, holdAt: NOW - 100, title: 'Daily digest' }),
    // Both marks (two panels pressed at once): Ideas wins, it shows in one place only.
    waits('both', 'Sam', { isHold: true, holdAt: NOW - 1, isIdea: true }),
    // Archived wins over everything.
    waits('x', 'Sam', { isArchived: true, bucket: 'library', isHold: true, holdAt: NOW - 1 }),
    // The hold has ended (something new happened): a normal card again.
    waits('back', 'Sam', { holdEnded: true, holdAt: NOW - 100000 }),
  ] as any[]
  const v = I.sortOut(rows, NOW, ['daily digest'])
  expect(v.holds.map(r => r.id)).toEqual(['h4', 'h2', 'h3', 'h1', 'h5'])
  expect(v.work.map(r => r.id).sort()).toEqual(['back', 'q', 'w'])
  expect(v.work.filter(r => r.bucket === 'working').length).toBe(3)
  expect(v.work.filter(r => r.bucket === 'needs').length).toBe(0)
  expect(v.ideas.map(r => r.id)).toEqual(['both'])
  expect(v.archived.map(r => r.id)).toEqual(['x'])
  expect(v.older.length).toBe(0)
  expect(v.autos.length).toBe(0)
  // Never restarted after a quit: the user parked it.
  const start = NOW
  const cand = { ...waits('c'), lastActivityAt: iso(start - 60000) } as any
  expect(I.isResumeCandidate(cand, start, 'me')).toBe(true)
  expect(I.isResumeCandidate({ ...cand, isHold: true }, start, 'me')).toBe(false)
})

test('hold: press On hold on a card waiting on a client -> out of "working", listed under on hold, and back with Bring back', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q', 'Sam', { title: 'Sam online presence onboarding' }), waits('z', 'Alex')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  // Before: all three count as working, nothing on hold.
  expect(await widget($)).toBe('3 working · 0 ready to archive')
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  // The button is on working and needs-you cards.
  expect(await ui.find({ key: 'hold-q' })).toBeDefined()
  expect(await ui.find({ key: 'hold-z' })).toBeDefined()

  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await ui.find({ key: 'card-z' })).toBeDefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: true, at: NOW })
  expect(await toastSaid(w, /is on hold/)).toBe('"Sam online presence onboarding" is on hold. It comes back by itself when something new happens in it.')
  // The mark remembers what the session looked like at the click.
  expect((w.store.get('hold:q') as any).seen).toBe(rows[1]!.lastActivityAt)
  expect(await widget($)).toBe('2 working · 0 ready to archive · 1 on hold')
  // Its own section at the bottom of the list, and the count at the top.
  expect((await until(ui, { type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (1)')
  expect(await ui.find({ key: 'tile-btn-hold' })).toBeDefined()

  // The count opens the list: who it waits on, since when, and two ways out.
  await ui.press({ key: 'tile-btn-hold' })
  await until(ui, { key: 'hold-back-q' })
  expect(await ui.find({ key: 'card-a' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^Showing only:/ }))?.text).toBe('Showing only: sessions on hold')
  expect((await ui.find({ type: 'Text', text: /put on hold/ }))?.text).toBe('Waiting on Sam · put on hold just now')
  expect(await ui.find({ key: 'hold-arch-q' })).toBeDefined()
  // Pressing the count again closes it (same as the other counts).
  await ui.press({ key: 'tile-btn-hold' })
  expect(await until(ui, { key: 'card-a' })).toBeDefined()

  // Another panel shares a list made before the click (no mark on "q"): it stays on hold.
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await widget($)).toBe('2 working · 0 ready to archive · 1 on hold')

  // Bring back, from the section at the bottom.
  await ui.press({ key: 'toggle-hold' })
  await until(ui, { key: 'hold-back-q' })
  await ui.press({ key: 'hold-back-q' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: false })
  expect(await toastSaid(w, /back in your work sessions/)).toBeDefined()
  expect(await widget($)).toBe('3 working · 0 ready to archive')
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  // And on hold again, a second time.
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  expect(w.store.get('hold:q')).toMatchObject({ on: true })
  await ui.unmount()
})

test('hold: which cards offer it: needs-you and stopped working cards yes; finished and running no', SLOW, async ($, on) => {
  const rows = [
    row('run', { title: 'Busy one' }),
    row('n', { isRunning: false, bucket: 'needs', forYou: 'Pick a name.', status: '⏳ Not yet: waiting on you', progress: undefined }),
    row('d', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined }),
  ]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-run' })
  expect(await ui.find({ key: 'hold-n' })).toBeDefined()
  // Claude is working in it right now: a hold would end at once, so no button.
  expect(await ui.find({ key: 'hold-run' })).toBeUndefined()
  expect(await ui.find({ key: 'hold-d' })).toBeUndefined()
  expect(await ui.find({ key: 'card-run' })).toBeDefined()
  expect(w.store.get('hold:run')).toBeUndefined()
  // A session waiting on the user can be parked too, and leaves "need you".
  expect(await widget($)).toBe('1 working · 1 ready to archive')
  await ui.press({ key: 'hold-n' })
  await until(ui, { key: 'card-n' }, false)
  expect(w.store.get('hold:n')).toMatchObject({ on: true })
  await ui.press({ key: 'tile-btn-hold' })
  expect((await until(ui, { type: 'Text', text: /put on hold/ }))?.text).toBe('Asked you: Pick a name. · put on hold just now')
  await ui.unmount()
})

test('hold: a mark made in another panel (or before a restart) is honoured; an empty list says how to use it', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('q', 'Sam', { lastActivityAt: iso(NOW - 2 * 3600000) }), waits('old', 'Jordan', { lastActivityAt: iso(NOW - 3 * 86400000) })]
  // "old" was put on hold two days ago, after it went quiet.
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:q': { on: true, at: NOW - 3600000 }, 'hold:old': { on: true, at: NOW - 2 * 86400000 }, 'hold:gone': { on: true, at: NOW }, 'hold:bad': 'nonsense', 'hold:bad2': { on: true } } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  await until(ui, { key: 'toggle-hold' })
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (2)')
  await ui.press({ key: 'tile-btn-hold' })
  await until(ui, { key: 'hold-back-old' })
  const lines = (await ui.findAll({ type: 'Text', text: /put on hold/ })).map((t: any) => t.text)
  expect(lines).toEqual(['Waiting on Jordan · put on hold 2 days ago', 'Waiting on Sam · put on hold 1 hour ago'])
  // The other panel brings "q" back: this panel follows on its next look.
  w.store.set('hold:q', { on: false, at: NOW + 1 })
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  await ui.press({ key: 'show-all' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  // Bring the last one back: the list is empty and says how to fill it.
  await ui.press({ key: 'tile-btn-hold' })
  await until(ui, { key: 'hold-back-old' })
  await ui.press({ key: 'hold-back-old' })
  expect((await until(ui, { type: 'Text', text: /^Nothing on hold/ }))?.text).toMatch(/Press "⏸ On hold" on a session/)
  await ui.unmount()
})

test('hold: comes back by itself when something new happens (a new message, or Claude running again)', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'p', title: 'Alex photos', events: WAITING('Alex'), lastActivityAt: iso(min(30)) },
    { id: 'k', title: 'Jordan logo', events: WAITING('Jordan'), lastActivityAt: iso(min(30)) },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  expect((await ui.find({ type: 'Text', text: /^Waiting on Sam$/ }))?.text).toBe('Waiting on Sam')
  for (const id of ['q', 'p', 'k']) {
    await ui.press({ key: 'hold-' + id })
    await until(ui, { key: 'card-' + id }, false)
  }
  await settle()
  const touched = () => w.calls.filter(c => /set_session|send_message|archive_session/.test(String(c.tool))).length
  const before = touched()
  // Nothing new: they stay on hold through every refresh.
  for (let i = 0; i < 3; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
  for (const id of ['q', 'p', 'k']) expect(await ui.find({ key: 'card-' + id })).toBeUndefined()
  expect((await until(ui, { type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (3)')
  // No model switch, no restart message, no archive: a parked session is left alone.
  expect(touched()).toBe(before)

  // Sam answered and Claude now asks the user something: the card is back, needing them.
  const q = app.find('q')!
  q.events = ASKS
  q.lastActivityAt = iso(NOW + 2.5 * 60000)
  // Claude is working again in Alex's.
  app.find('p')!.isRunning = true
  for (let i = 0; i < 2; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(await until(ui, { key: 'card-p' })).toBeDefined()
  expect(await ui.find({ key: 'go-q' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^What to do:/ }))?.text).toBe('What to do: Pick the logo.')
  expect((await ui.findAll({ type: 'Text', text: /^Back from On hold/ })).length).toBe(2)
  // Jordan's is untouched.
  expect(await ui.find({ key: 'card-k' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (1)')

  // The user answers, Claude finishes the turn and waits on Sam again: it stays a
  // normal card (it never slips back on hold by itself)...
  app.find('p')!.isRunning = false
  app.find('p')!.lastActivityAt = iso(NOW + 5.5 * 60000)
  await w.clock.advance(60_000)
  await settle()
  expect(await ui.find({ key: 'card-p' })).toBeDefined()
  // ...until they press On hold again.
  await ui.press({ key: 'hold-p' })
  await until(ui, { key: 'card-p' }, false)
  await w.clock.advance(60_000)
  await settle()
  expect(await ui.find({ key: 'card-p' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (2)')
  await ui.unmount()
})

test('hold: Archive it from the on hold list archives; Bring back from Archived returns it to the work list, not to on hold', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'q', title: 'Sam onboarding', events: WAITING('Sam'), lastActivityAt: iso(min(30)) },
    { id: 'no', title: 'Locked one', events: WAITING('Alex'), lastActivityAt: iso(min(30)), refuseArchive: 'Error: the session is pinned' },
    { id: 'a', title: 'Other work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-q' })
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  await ui.press({ key: 'hold-no' })
  await until(ui, { key: 'card-no' }, false)
  await ui.press({ key: 'tile-btn-hold' })
  await until(ui, { key: 'hold-arch-q' })
  await ui.press({ key: 'hold-arch-q' })
  expect(await toastSaid(w, /^Archived\.$/)).toBe('Archived.')
  expect(app.find('q')?.isArchived).toBe(true)
  await until(ui, { key: 'hold-arch-q' }, false)
  // The app refuses one: it says why, and the session stays on hold.
  await ui.press({ key: 'hold-arch-no' })
  expect(await toastSaid(w, /pinned/)).toMatch(/pinned/)
  await settle()
  expect(await ui.find({ key: 'hold-back-no' })).toBeDefined()
  // Back from Archived: a normal card in the work list.
  await ui.press({ key: 'tile-btn-archived' })
  await until(ui, { key: 'unarch-q' })
  await ui.press({ key: 'unarch-q' })
  await settle()
  await ui.press({ key: 'show-all' })
  expect(await until(ui, { key: 'card-q' })).toBeDefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: false })
  expect((await ui.find({ type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (1)')
  await ui.unmount()
})

test('hold: a session is in one place only: Ideas takes it out of on hold, and on hold wins over a stale Ideas mark', SLOW, async ($, on) => {
  // "e": its hold ended (new activity after the mark), so it has a card again.
  const rows = [row('a', {}), waits('e', 'Sam', { lastActivityAt: iso(NOW - 60000) }), waits('q')]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hold:e': { on: true, at: NOW - 3600000 } } })
  const ui = await start($)
  await until(ui, { key: 'card-e' })
  expect((await until(ui, { type: 'Text', text: /^Back from On hold/ }))?.text).toBe('Back from On hold: something new happened in it.')
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  // Set aside as an idea: the old hold mark is cleared, so it can't come back as "on hold".
  await ui.press({ key: 'idea-e' })
  await until(ui, { key: 'card-e' }, false)
  expect(w.store.get('idea:e')).toMatchObject({ on: true })
  expect(w.store.get('hold:e')).toMatchObject({ on: false })
  // On hold, then Ideas pressed in another panel a moment later: Ideas shows it, once.
  await ui.press({ key: 'hold-q' })
  await until(ui, { key: 'card-q' }, false)
  w.store.set('idea:q', { on: true, at: NOW + 5 })
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(await ui.find({ key: 'toggle-hold' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /Ideas folder \(/ }))?.text).toBe('▸ 💡 Ideas folder (2)')
  await ui.unmount()
})

test('hold: older sessions (quiet 2+ days) can be put on hold from their row', SLOW, async ($, on) => {
  const rows = [row('a', {}), waits('o', 'Sam', { lastActivityAt: iso(NOW - 3 * 86400000) }), row('od', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, lastActivityAt: iso(NOW - 3 * 86400000) })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'toggle-older' })
  await ui.press({ key: 'toggle-older' })
  await until(ui, { key: 'older-hold-o' })
  // Not on a finished one.
  expect(await ui.find({ key: 'older-hold-od' })).toBeUndefined()
  await ui.press({ key: 'older-hold-o' })
  await until(ui, { key: 'older-hold-o' }, false)
  expect(w.store.get('hold:o')).toMatchObject({ on: true })
  expect((await until(ui, { type: 'Text', text: /On hold \(/ }))?.text).toBe('▸ ⏸ On hold (1)')
  await ui.unmount()
})

test('hold: demo mode changes nothing real', { timeoutMs: 30000 }, async ($, on) => {
  const app = fakeApp([{ id: 'real1', title: 'A real client project', events: WAITING('Sam') }])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-real1' })
  await $.command.run({ command: 'gearshift', args: 'demo' } as any)
  await until(ui, { key: 'card-demo-fix' })
  await ui.press({ key: 'hold-demo-fix' })
  expect(await toastSaid(w, /^Demo mode/)).toMatch(/nothing real is opened or changed/)
  await settle()
  expect(await ui.find({ key: 'card-demo-fix' })).toBeDefined()
  expect([...w.store.keys()].filter(k => k.startsWith('hold:'))).toEqual([])
  await ui.unmount()
})

// v85: the way out of a wrong "needs you", right where it shows.
test('v85: "Nothing to answer" clears the box under the count, stays away, and a new question brings it back', SLOW, async ($, on) => {
  const asks = row('q', { isRunning: false, bucket: 'needs', forYou: 'Pick the logo.', status: '⏳ Not yet: waiting on you', hasRecap: true, progress: undefined })
  const open = row('o', { isRunning: false, appState: 'needs_input', bucket: 'needs', forYou: 'Claude asked you something. Open it to answer.', progress: undefined })
  const rows = [row('a', {}), asks, open]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'who-no-q' })
  // A question the app really has open can't be waved away by mistake.
  expect(await ui.find({ key: 'who-o' })).toBeDefined()
  expect(await ui.find({ key: 'who-no-o' })).toBeUndefined()

  await ui.press({ key: 'who-no-q' })
  await until(ui, { key: 'who-q' }, false)
  expect(await ui.find({ key: 'who-q' })).toBeUndefined()
  expect(await ui.find({ key: 'card-q' })).toBeUndefined()
  expect(w.store.get('hold:q')).toMatchObject({ on: true })

  // The same old list from another panel does not bring it back.
  w.store.set('shared-snapshot', shared(rows, { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  await settle()
  expect(await ui.find({ key: 'who-q' })).toBeUndefined()

  // Something new in that session does.
  const later = { ...asks, forYou: 'Pick the color.', lastActivityAt: iso(NOW + 21000) }
  w.store.set('shared-snapshot', shared([rows[0], later, open], { checkedAt: NOW + 22000, rev: NOW + 22000 }))
  await w.clock.advance(20000)
  expect(await until(ui, { key: 'who-q' })).toBeDefined()
  await ui.unmount()
})
