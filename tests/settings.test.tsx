// The panel as a new install gets it (the default settings): it recommends and
// offers buttons, and never changes another session by itself. Then each
// setting is checked on its own.
import { expect, test } from 'claude-code/testing'

import { ALL_ON, CODE, FABLE, OPUS, fakeApp, min, pause, row, shared, speed, start, until, world } from './world'

const tip = (pick: string, why: string, step = 'Reviewer check') => ({ step, isGood: pick === 'fable', pick, why })
const STRANGER = { timeoutMs: 30000 }
const CUT = 'Claude was cut off mid-work on "build the page". Open it and type "keep going".'

const WORKING = '[user] go\n[assistant] Working on it.'
const switchRun = async ($: any, on: any) => {
  const app = fakeApp([{ id: 'f', isRunning: true, model: OPUS, events: WORKING }])
  const rows = [row('f', { link: 'claude://claude.ai/epitaxy/local_f', speed: speed(OPUS), fable: tip('fable', 'This step plans the site design.') })]
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-f' })
  for (let i = 0; i < 4; i++) {
    await w.clock.advance(60_000)
    for (let j = 0; j < 6; j++) await pause()
  }
  return { w, ui, app }
}

test("owner's settings: the same session is switched to its best model by itself", { timeoutMs: 30000, options: ALL_ON }, async ($, on) => {
  const { w, ui } = await switchRun($, on)
  expect(w.sets('model', 'f')[0]).toMatchObject({ model: FABLE })
  await ui.unmount()
})

test('new install: the best model is recommended with a button, never switched by itself', STRANGER, async ($, on) => {
  const { w, ui, app } = await switchRun($, on)
  expect(w.sets('model').length).toBe(0)
  expect(w.sets('fast').length).toBe(0)
  expect((await until(ui, { type: 'Text', text: /^Best model: Fable\./ }))?.text).toBe('Best model: Fable. This step plans the site design.')
  // A press does it.
  await ui.press({ key: 'fable-on-f' })
  for (let i = 0; i < 40 && w.sets('model', 'f').length === 0; i++) await pause()
  expect(w.sets('model', 'f')[0]).toMatchObject({ session_id: 'f', model: FABLE })
  expect(app.find('f')?.model).toBe(FABLE)
  await ui.unmount()
})

test('new install: a cut-off session offers Restart it, and nothing is sent until it is pressed', STRANGER, async ($, on) => {
  const rows = [row('c', { isRunning: false, bucket: 'needs', forYou: CUT, progress: undefined, lastActivityAt: new Date(min(30)).toISOString() })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'continue-c' })
  const sends = () => w.calls.filter(c => /send_message$/.test(String(c.tool)))
  expect(sends().length).toBe(0)
  await ui.press({ key: 'continue-c' })
  for (let i = 0; i < 40 && sends().length === 0; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  expect(sends().length).toBe(1)
  expect(JSON.stringify(sends()[0])).toContain('Please continue from where you left off.')
  await ui.unmount()
})

test('with automatic restart on, the Restart it button is not shown (the panel does it itself)', { timeoutMs: 30000, options: ALL_ON }, async ($, on) => {
  const rows = [row('c', { isRunning: false, bucket: 'needs', forYou: CUT, progress: undefined }), row('a')]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-c' })
  expect(await ui.find({ key: 'continue-c' })).toBeUndefined()
  await ui.unmount()
})

const compose = async ($: any, on: any) => {
  world(on)
  on('prompt.compose', () => ({ sections: [{ id: 'base', scope: 'shared', text: 'base' }] }) as any)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.prompt.compose({ model: OPUS, promptModel: OPUS, surfaces: ['desktop'], outputStyle: null, traits: [], tools: ['mcp__ccd_turn__update_plan', 'Bash'] })
  // Let the first refresh finish before the test ends.
  for (let i = 0; i < 10; i++) await pause()
  return r.sections.map((s: any) => s.id)
}

test("new install: Claude's instructions get only the status-line paragraph", STRANGER, async ($, on) => {
  const ids = await compose($, on)
  expect(ids).toContain('gearshift:status-line')
  expect(ids).not.toContain('gearshift:step-minutes')
})

test("owner's settings: the minutes paragraph, no status line (the recap carries it)", { timeoutMs: 30000, options: ALL_ON }, async ($, on) => {
  const ids = await compose($, on)
  expect(ids).toContain('gearshift:step-minutes')
  expect(ids).not.toContain('gearshift:status-line')
})

test('both paragraphs off: the instructions are left exactly as they were', { timeoutMs: 30000, options: { askStatusLine: false, askStepMinutes: false } }, async ($, on) => {
  const ids = await compose($, on)
  expect(ids.filter((i: string) => i.startsWith('gearshift:'))).toEqual([])
})

test('AI reads off: the panel still draws and never calls a model', { timeoutMs: 30000, options: { aiReads: false } }, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: true, model: OPUS, events: WORKING }, { id: 'b', isRunning: false, events: '[user] go\n[assistant] Here is a long answer with no recap.' }])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  for (let i = 0; i < 4; i++) {
    await w.clock.advance(60_000)
    for (let j = 0; j < 6; j++) await pause()
  }
  expect(await ui.find({ key: 'card-b' })).toBeDefined()
  expect(w.modelCalls.length).toBe(0)
  await ui.unmount()
})

test('AI reads on (the default): the same sessions are read by a model', STRANGER, async ($, on) => {
  const app = fakeApp([{ id: 'a', isRunning: true, model: OPUS, events: WORKING }, { id: 'b', isRunning: false, events: '[user] go\n[assistant] Here is a long answer with no recap.' }])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  for (let i = 0; i < 4; i++) {
    await w.clock.advance(60_000)
    for (let j = 0; j < 6; j++) await pause()
  }
  expect(w.modelCalls.length).toBeGreaterThan(0)
  await ui.unmount()
})

// A wrong-type value in settings.json is refused by Claude Code itself before
// the panel loads (the engine checks userConfig); readSettings covers the rest
// (see helpers.test.tsx). Here: odd but allowed values still draw the panel.
test('odd settings (empty or messy titles) never stop the panel', { timeoutMs: 30000, options: { scheduledTitles: ' | | ', autoSwitchModel: false } }, async ($, on) => {
  const rows = [row('f', { speed: speed(OPUS), fable: tip('fable', 'Plans the design.') })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'fable-on-f' })
  expect(w.sets('model').length).toBe(0)
  await ui.unmount()
})
