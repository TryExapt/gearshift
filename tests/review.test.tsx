// Independent review (Dec 5, 2026): tests that show bugs. Each asserts the
// behaviour the rules promise, so a FAIL here is the bug.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { ALL_ON, CODE, FABLE, OPUS, SONNET, fakeApp, pause, row, shared, speed, start, until, world } from './world'

const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await pause()
}
const WORKING = '[user] go\n[assistant] Working on it.'

// R2/R7: a plain terminal Claude Code (no desktop app) has no session tools.
// Every failed refresh schedules one more refresh 15 s later, and the 60 s
// timer starts a new chain each minute, so the calls grow without end.
test('REVIEW R2: without the session tools, failing refreshes do not pile up', { timeoutMs: 60000 }, async ($, on) => {
  const app = { handle: (e: any) => ({ deny: 'No tool named ' + String(e.tool) }) }
  const w = world(on, { app, store: { 'latest-code': CODE } })
  await start($)
  const lists = () => w.calls.filter((c: any) => /list_sessions$/.test(String(c.tool))).length
  const minutes = async (m: number) => {
    for (let i = 0; i < m * 4; i++) {
      await w.clock.advance(15_000)
      await settle(3)
    }
  }
  await minutes(2)
  const a0 = lists()
  await minutes(3)
  const early = lists() - a0 // calls in minutes 2-5
  await minutes(20)
  const b0 = lists()
  await minutes(3)
  const late = lists() - b0 // calls in minutes 25-28
  // A steady retry rate would give about the same number of calls in each window.
  expect({ early, late }).toEqual({ early, late: early })
})

// Demo mode must never show a real session. A refresh that was already under
// way when "/gearshift demo" ran finishes afterwards and puts the real list back.
test('REVIEW demo: a refresh in flight when demo starts never shows real sessions', { timeoutMs: 30000 }, async ($, on) => {
  const base = fakeApp([{ id: 'real1', title: 'Secret client project', isRunning: true, model: SONNET, events: WORKING }])
  let release: () => void = () => undefined
  const gate = new Promise<void>(r => (release = r))
  let isGated = true
  const app = {
    ...base,
    handle: async (e: any) => {
      if (isGated && /list_events$/.test(String(e.tool))) await gate
      return base.handle(e)
    },
  }
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await settle()
  await $.command.run({ command: 'gearshift', args: 'demo' } as any)
  await until(ui, { key: 'card-demo-build' })
  isGated = false
  release()
  await settle(20)
  expect(await ui.find({ type: 'Text', text: /Secret client project/ })).toBeUndefined()
  expect(await ui.find({ key: 'card-demo-build' })).toBeDefined()
  void w
  await ui.unmount()
})

// Demo rows must never reach the list every panel shares: a model read that
// started before demo mode ends after it and publishes the sample rows.
test('REVIEW demo: sample sessions are never written to the shared list', { timeoutMs: 30000 }, async ($, on) => {
  const app = fakeApp([{ id: 'real1', title: 'Real work', isRunning: true, model: OPUS, events: WORKING }])
  let release: () => void = () => undefined
  const gate = new Promise<void>(r => (release = r))
  const w = world(on, {
    app,
    store: { 'latest-code': CODE },
    model: async () => {
      await gate
      return { isAnswered: true, text: '{"pick":"sonnet","why":"This work is routine.","minutes_left":5,"steps_left":1}' }
    },
  })
  const ui = await start($)
  for (let i = 0; i < 40 && w.modelCalls.length === 0; i++) await pause()
  expect(w.modelCalls.length).toBeGreaterThan(0)
  await $.command.run({ command: 'gearshift', args: 'demo' } as any)
  await until(ui, { key: 'card-demo-build' })
  release()
  await settle(20)
  const sharedRows = ((w.store.get('shared-snapshot') as any)?.rows ?? []).map((r: any) => r.id)
  expect(sharedRows.filter((id: string) => id.startsWith('demo-'))).toEqual([])
  await ui.unmount()
})

// R6/R8: 'latest-code' only ever goes up. After a newer copy ran once (a beta,
// a dev copy, a later version uninstalled), this copy calls itself outdated
// for good: it stops sharing, stops automatic switching and restarts, and
// tells the user to quit Claude, which does not help.
test('REVIEW R8: a newer copy that ran once does not disable this one for good', { timeoutMs: 30000, options: ALL_ON }, async ($, on) => {
  const app = fakeApp([{ id: 'f', isRunning: true, model: OPUS, events: WORKING }])
  const tip = { step: 'Reviewer check', isGood: true, pick: 'fable', why: 'This step plans the site design.' }
  const rows = [row('f', { speed: speed(OPUS), fable: tip })]
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows), 'latest-code': CODE + 1 } })
  const ui = await start($)
  await until(ui, { key: 'card-f' })
  // Two hours with no newer panel open anywhere.
  for (let i = 0; i < 120; i++) {
    await w.clock.advance(60_000)
    await settle(2)
  }
  expect(await ui.find({ type: 'Text', text: /older copy/ })).toBeUndefined()
  expect(w.sets('model', 'f').length).toBeGreaterThan(0)
  void FABLE
  await ui.unmount()
})

// R5: text inside a tool result or a pasted message that contains a line
// starting "[assistant]" is read as Claude's own recap.
// Known limit, kept on purpose: the session text format cannot tell a pasted
// "[assistant]" line from Claude's own. Skipped, not fixed.
// (The R5 test was removed: it shows the known limit above.)

// R1: a damaged shared list (the store is a plain file every panel reads)
// must not stop the panel from drawing.
test('REVIEW R1: a damaged row in the shared list never stops the panel', { timeoutMs: 30000 }, async ($, on) => {
  const app = fakeApp([{ id: 'ok', title: 'Fine work', isRunning: true, events: WORKING }])
  const bad = [{ id: 'x', title: 42, lastActivityAt: null, isRunning: 'yes', bucket: 'working', progress: { steps: 'none' } }]
  const w = world(on, { app, store: { 'shared-snapshot': shared(bad), 'latest-code': CODE } })
  const ui = await start($)
  await settle(10)
  // Within the first 20 seconds the panel shows something (the counts row at least).
  expect(await until(ui, { key: 'tile-btn-needs' })).toBeDefined()
  void w
  await ui.unmount()
})
