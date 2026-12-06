// Demo mode ("/gearshift demo"): three sample sessions for screen recordings.
// The three shots a video needs, and proof that nothing real is touched.
import { expect, test } from 'claude-code/testing'

import { CODE, PANE, SONNET, fakeApp, pause, start, until, world } from './world'

const SLOW = { timeoutMs: 30000 }
const settle = async () => {
  for (let i = 0; i < 8; i++) await pause()
}
// Calls that change or read a real session (the session list itself is fine to ask for).
const realCalls = (w: any) => w.calls.filter((c: any) => /set_session|send_message|archive|list_events|get_session/.test(String(c.tool)))

const setup = async ($: any, on: any) => {
  const app = fakeApp([{ id: 'real1', title: 'A real client project', isRunning: true, model: SONNET, events: '[user] go\n[assistant] Working.' }])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-real1' })
  const before = w.calls.length
  const said = await $.command.run({ command: 'gearshift', args: 'demo' } as any)
  await settle()
  return { w, ui, app, before, said }
}

test('demo on: only the three sample sessions show, one in each state (shot 1)', SLOW, async ($, on) => {
  const { w, ui, said } = await setup($, on)
  expect(JSON.stringify(said)).toContain('Demo mode is on')
  await until(ui, { key: 'card-demo-build' })
  expect(await ui.find({ key: 'card-real1' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /A real client project/ })).toBeUndefined()
  for (const t of ['Build landing page', 'Fix contact form', 'Write blog post']) expect(await ui.find({ type: 'Text', text: t })).toBeDefined()
  // needs you / working / done, one each.
  expect((await ui.find({ type: 'Text', text: /^What to do:/ }))?.text).toBe('What to do: Approve the new wording for the form.')
  expect(await ui.find({ type: 'Text', text: /^Step 4 of 6/ })).toBeDefined()
  expect(await ui.find({ key: 'arch-demo-blog' })).toBeDefined()
  expect(w.store.get('demo')).toBe(true)
  await ui.unmount()
})

test('demo: Hurry shows the comparison, and nothing real is switched (shot 2)', SLOW, async ($, on) => {
  const { w, ui, before } = await setup($, on)
  await until(ui, { key: 'hurry-on-demo-build' })
  expect(await ui.find({ type: 'Text', text: /^Hurry \(Opus \+ fast mode\): about [0-9]+ min left, saves about [0-9]+ min\. Costs about/ })).toBeDefined()
  await ui.press({ key: 'hurry-on-demo-build' })
  await until(ui, { key: 'hurry-off-demo-build' })
  expect(await ui.find({ type: 'Text', text: '🚀 Hurry is on' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Hurry speed: about [0-9]+ min left\. Recommended speed would be about [0-9]+ min, so Hurry saves about [0-9]+ min\.$/ })).toBeDefined()
  await ui.press({ key: 'hurry-off-demo-build' })
  await until(ui, { key: 'hurry-on-demo-build' })
  expect(realCalls({ calls: w.calls.slice(before) })).toEqual([])
  await ui.unmount()
})

test('demo: the model recommendation shows with its button, and a press changes only the sample (shot 3)', { timeoutMs: 30000, options: { autoSwitchModel: true } }, async ($, on) => {
  const { w, ui, before } = await setup($, on)
  const rec = await until(ui, { type: 'Text', text: /^Best model: Fable\./ })
  expect(rec?.text).toBe('Best model: Fable. This step plans the page design.')
  await ui.press({ key: 'fable-on-demo-build' })
  await until(ui, { type: 'Text', text: /^You're on Fable because/ })
  // A minute on: the timers run, still nothing real.
  await w.clock.advance(60_000)
  await settle()
  await w.clock.advance(60_000)
  await settle()
  expect(await ui.find({ key: 'card-demo-build' })).toBeDefined()
  expect(realCalls({ calls: w.calls.slice(before) })).toEqual([])
  await ui.unmount()
})

test('demo: open, archive and restart buttons never reach a real session', SLOW, async ($, on) => {
  const { w, ui, before } = await setup($, on)
  await until(ui, { key: 'arch-demo-blog' })
  await ui.press({ key: 'arch-demo-blog' })
  await until(ui, { key: 'arch-demo-blog' }, false)
  await ui.press({ key: 'go-demo-fix' }).catch(() => undefined)
  await settle()
  expect(realCalls({ calls: w.calls.slice(before) })).toEqual([])
  expect(w.calls.slice(before).filter((c: any) => /explorer|open/.test(JSON.stringify(c)) && /process/.test(JSON.stringify(c)))).toEqual([])
  await ui.unmount()
})

test('demo off: the real sessions come back', SLOW, async ($, on) => {
  const { w, ui } = await setup($, on)
  await until(ui, { key: 'card-demo-build' })
  const said = await $.command.run({ command: 'gearshift', args: 'demo off' } as any)
  expect(JSON.stringify(said)).toContain('Demo mode is off')
  await until(ui, { key: 'card-real1' })
  expect(await ui.find({ key: 'card-demo-build' })).toBeUndefined()
  expect(w.store.has('demo')).toBe(false)
  void PANE
  await ui.unmount()
})
