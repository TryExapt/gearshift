// v90: the roll call between the counts and the cards. One line per open
// session (name, what it's doing, model, time left) with the totals on top.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { ALL_ON, CODE, FABLE, NOW, OPUS, PANE, SONNET, fakeApp, pause, progress, row, shared, speed, start, until, world } from './world'

const SLOW = { timeoutMs: 30000, options: ALL_ON }
const tail = (n: number) => progress({ steps: [{ text: 'Check the store on a phone', status: 'now', minutes: n, startedAt: NOW }] })
const SUM = 'Getting the book store ready to launch. The store works on a computer; the phone check is under way.'

const rows = () => [
  row('quick', { progress: tail(10), speed: speed(FABLE), summary: { at: NOW, act: 'x', text: SUM } }),
  row('slow', { progress: tail(40), speed: speed(OPUS) }),
  row('ask', { isRunning: false, bucket: 'needs', forYou: 'OK to merge the fixes.', status: '⏳ Not yet: waiting on you', progress: undefined, speed: speed(SONNET) }),
  row('fin', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, speed: speed(SONNET) }),
]

test('v90 totals: the wait is the longest session, the work is the sum, finished sessions are left out', async () => {
  const list = I.rollRows(rows() as any)
  expect(list.map(r => r.id).join(',')).toBe('quick,slow,ask')
  const t = I.rollTotals(list, NOW)
  expect(t.n).toBe(3)
  expect(t.nNeeds).toBe(1)
  expect(t.nTimed).toBe(2)
  expect(t.nUntimed).toBe(0)
  const quick = I.rowMinutesLeft(list[0] as any, NOW)!
  const slow = I.rowMinutesLeft(list[1] as any, NOW)!
  expect(slow).toBeGreaterThan(quick)
  expect(t.untilDone).toBe(slow)
  expect(t.work).toBe(quick + slow)
  expect(t.models).toBe('1 Fable · 1 Opus · 1 Sonnet')
})

test('v90 totals: a working session with no estimate is counted apart, never as 0 minutes', async () => {
  const t = I.rollTotals([row('x', { progress: undefined }) as any], NOW)
  expect(t.nTimed).toBe(0)
  expect(t.nUntimed).toBe(1)
  expect(t.models).toBe('')
})

test("v90 what it's doing: the summary when there is one, else what the panel already knows", async () => {
  const [quick, slow, ask] = rows() as any[]
  expect(I.rollText(quick)).toBe(SUM)
  expect(I.rollText(slow)).toBe('Now: Check the store on a phone.')
  expect(I.rollText(ask)).toBe('OK to merge the fixes.')
  expect(I.rollText(row('bare', { progress: undefined }) as any)).toBe('Claude is working on it.')
  expect(I.rollTime(ask, NOW)).toBe('needs you')
  expect(I.rollTime(row('bare', { progress: undefined }) as any, NOW)).toBe('no estimate')
  expect(I.rollTime(slow, NOW)).toMatch(/min$/)
})

test('v90 summary text: markdown is stripped and a long answer is cut at a sentence end', async () => {
  expect(I.cleanSummary('**Building** the `store`.  It   is half done.')).toBe('Building the store. It is half done.')
  const long = 'First sentence about the whole job that is being done here. ' + 'More and more words follow on and on. '.repeat(12)
  const cut = I.cleanSummary(long)
  expect(cut.length).toBeLessThanOrEqual(320)
  expect(cut.endsWith('.')).toBe(true)
})

test('v90 summary reads: once, then again only when the session has moved on and 10 minutes have passed', async () => {
  const r = row('a', { lastActivityAt: 'T2' }) as any
  expect(I.needsSummary(r, undefined, NOW)).toBe(true)
  expect(I.needsSummary(r, { at: NOW - 60 * 60000, act: 'T2', text: SUM }, NOW)).toBe(false)
  expect(I.needsSummary(r, { at: NOW - 2 * 60000, act: 'T1', text: SUM }, NOW)).toBe(false)
  expect(I.needsSummary(r, { at: NOW - 11 * 60000, act: 'T1', text: SUM }, NOW)).toBe(true)
  expect(I.needsSummary({ ...r, bucket: 'done' }, undefined, NOW)).toBe(false)
  expect(I.needsSummary({ ...r, isArchived: true }, undefined, NOW)).toBe(false)
})

test('v90 panel: the roll call sits above the cards with totals, a line per open session, and folds', SLOW, async ($, on) => {
  const w = world(on, { store: { 'shared-snapshot': shared(rows()), 'latest-code': CODE } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 50 }, surface: 'desktop' })
  await until(ui, { key: 'card-slow' })
  expect(await ui.find({ key: 'roll-call' })).toBeDefined()
  expect(await ui.find({ key: 'roll-call', text: '3 sessions' })).toBeDefined()
  expect(await ui.find({ key: 'roll-call', text: /until all are done/ })).toBeDefined()
  expect(await ui.find({ key: 'roll-call', text: '1 Fable · 1 Opus · 1 Sonnet' })).toBeDefined()
  expect(await ui.find({ key: 'roll-call', text: /of work in total, running at the same time · 1 needs you/ })).toBeDefined()
  expect(await ui.find({ key: 'roll-quick', text: SUM })).toBeDefined()
  expect(await ui.find({ key: 'roll-ask', text: 'OK to merge the fixes.' })).toBeDefined()
  // A finished session is on its card, not in the roll call.
  expect(await ui.find({ key: 'roll-fin' })).toBeUndefined()
  expect(await ui.find({ key: 'card-fin' })).toBeDefined()
  // A narrow panel stacks each line: no column headings.
  expect(await ui.find({ key: 'roll-head' })).toBeUndefined()
  // Hide the list: the totals stay, the lines go; remembered for this panel.
  await ui.press({ key: 'roll-fold' })
  await until(ui, { key: 'roll-quick' }, false)
  expect(await ui.find({ key: 'roll-quick' })).toBeUndefined()
  expect(await ui.find({ key: 'roll-call', text: '3 sessions' })).toBeDefined()
  expect(await ui.find({ key: 'card-quick' })).toBeDefined()
  await ui.press({ key: 'roll-fold' })
  await until(ui, { key: 'roll-quick' })
  expect(await ui.find({ key: 'roll-quick' })).toBeDefined()
  expect(w.sets('model').length).toBe(0)
  await ui.unmount()
})

test('v90 panel: with room, the roll call is four columns with headings', SLOW, async ($, on) => {
  world(on, { store: { 'shared-snapshot': shared(rows()), 'latest-code': CODE } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 60 }, surface: 'desktop' })
  await until(ui, { key: 'roll-call' })
  expect(await ui.find({ key: 'roll-head' })).toBeDefined()
  for (const label of ['Session', "What it's doing", 'Model', 'Time left']) expect(await ui.find({ type: 'Text', text: label })).toBeDefined()
  expect(await ui.find({ key: 'roll-quick', text: SUM })).toBeDefined()
  await ui.unmount()
})

test('v90 panel: nothing open means no roll call', SLOW, async ($, on) => {
  world(on, { store: { 'shared-snapshot': shared([row('fin', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined })]), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-fin' })
  expect(await ui.find({ key: 'roll-call' })).toBeUndefined()
  await ui.unmount()
})

test('v90 summaries: a working session is read by the model and its two sentences reach the roll call and the store', SLOW, async ($, on) => {
  const WORKING = '[user] get the store ready\n[assistant] Checking the cart on a phone now.\n\n## What\'s left\n**For you:** Nothing right now.\n\n⏳ Not yet: Claude is still working on the phone check'
  const app = fakeApp([{ id: 'a', title: 'Store launch', isRunning: true, state: 'working', model: OPUS, events: WORKING }])
  const w = world(on, {
    app,
    store: { 'latest-code': CODE },
    model: (e: any) => (/two-sentence status line/.test(String(e.system ?? '')) ? { isAnswered: true, text: JSON.stringify({ summary: SUM }) } : { isAnswered: false, text: '' }),
  })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  for (let i = 0; i < 4 && (await ui.find({ key: 'roll-a', text: SUM })) === undefined; i++) {
    await w.clock.advance(60_000)
    for (let j = 0; j < 6; j++) await pause()
  }
  expect(await ui.find({ key: 'roll-a', text: SUM })).toBeDefined()
  const saved = w.store.get('sum:a') as any
  expect(saved?.text).toBe(SUM)
  const asked = w.modelCalls.filter(c => /two-sentence status line/.test(String(c.system ?? '')))
  expect(asked.length).toBe(1)
  // The transcript goes in as data, between tags.
  expect(String(asked[0].prompt)).toContain('<session_end>')
  expect(String(asked[0].prompt)).toContain('Checking the cart on a phone now.')
  await ui.unmount()
})

test('v91 fold rule: one line flips against the all-lines mode', async () => {
  expect(I.isRollShut({}, 'a')).toBe(false)
  expect(I.isRollShut({ 'roll-x-a': true }, 'a')).toBe(true)
  expect(I.isRollShut({ 'roll-short': true }, 'a')).toBe(true)
  expect(I.isRollShut({ 'roll-short': true, 'roll-x-a': true }, 'a')).toBe(false)
})

test('v91 panel: each line folds on its own, and Collapse all / Expand all fold every line', SLOW, async ($, on) => {
  const w = world(on, { store: { 'shared-snapshot': shared(rows()), 'latest-code': CODE } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 60 }, surface: 'desktop' })
  await until(ui, { key: 'roll-text-quick' })
  expect(await ui.find({ key: 'box-roll-all', text: 'Collapse all' })).toBeDefined()
  // One line: its words go, its name, model and time stay; the others are untouched.
  await ui.press({ key: 'roll-tog-quick' })
  await until(ui, { key: 'roll-text-quick' }, false)
  expect(await ui.find({ key: 'roll-quick' })).toBeDefined()
  expect(await ui.find({ key: 'roll-text-slow' })).toBeDefined()
  await ui.press({ key: 'roll-tog-quick' })
  await until(ui, { key: 'roll-text-quick' })
  // Collapse all: every line folds, and the button turns into Expand all.
  await ui.press({ key: 'roll-all' })
  await until(ui, { key: 'roll-text-slow' }, false)
  for (const id of ['quick', 'slow', 'ask']) {
    expect(await ui.find({ key: 'roll-text-' + id })).toBeUndefined()
    expect(await ui.find({ key: 'roll-' + id })).toBeDefined()
  }
  expect(await ui.find({ key: 'box-roll-all', text: 'Expand all' })).toBeDefined()
  // Expand all opens every line again.
  await ui.press({ key: 'roll-all' })
  await until(ui, { key: 'roll-text-quick' })
  expect(await ui.find({ key: 'roll-text-slow' })).toBeDefined()
  expect(await ui.find({ key: 'roll-text-ask' })).toBeDefined()
  expect(await ui.find({ key: 'box-roll-all', text: 'Collapse all' })).toBeDefined()
  // While all are folded, one line can still be opened on its own.
  await ui.press({ key: 'roll-all' })
  await until(ui, { key: 'roll-text-ask' }, false)
  await ui.press({ key: 'roll-tog-ask' })
  for (let j = 0; j < 6; j++) await pause()
  await until(ui, { key: 'roll-text-ask' })
  expect(await ui.find({ key: 'roll-text-ask' })).toBeDefined()
  expect(await ui.find({ key: 'roll-text-quick' })).toBeUndefined()
  expect(w.sets('model').length).toBe(0)
  await ui.unmount()
})
