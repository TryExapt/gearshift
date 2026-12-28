// One test for each past bug that had none (bug list: draft spec, section O).
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { ALL_ON, CODE, FABLE, NOW, OPUS, fakeApp, pause, row, shared, speed, start, until, world } from './world'

const SLOW = { timeoutMs: 30000 }
const settle = async () => {
  for (let i = 0; i < 8; i++) await pause()
}
const DONE = "[user] go\n[assistant] ## What we did\n- Things.\n\n## What's left\n**For you:** Nothing right now.\n\n✅ OK to archive"
const toastSaid = async (w: any, re: RegExp) => {
  for (let i = 0; i < 60 && !w.toasts.some((t: string) => re.test(t)); i++) await pause()
  return w.toasts.find((t: string) => re.test(t))
}

test('v32: archive says what happened: "Archived." or the reason it could not', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'ok', title: 'Finished work', events: DONE },
    { id: 'no', title: 'Locked work', events: DONE, refuseArchive: 'Error: the session is pinned' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'arch-ok' })
  await ui.press({ key: 'arch-ok' })
  expect(await toastSaid(w, /^Archived\.$/)).toBe('Archived.')
  expect(app.find('ok')?.isArchived).toBe(true)
  await until(ui, { key: 'arch-no' })
  await ui.press({ key: 'arch-no' })
  expect(await toastSaid(w, /pinned/)).toMatch(/pinned/)
  expect(app.find('no')?.isArchived).not.toBe(true)
  await ui.unmount()
})

test('v21: a click on a card with no usable link still says something', SLOW, async ($, on) => {
  const rows = [row('b', { isRunning: false, bucket: 'needs', link: 'claude://claude.ai/bad link', forYou: 'Answer the question.', status: '⏳ Not yet: waiting on you', progress: undefined })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'go-b' })
  await ui.press({ key: 'go-b' })
  expect(await toastSaid(w, /open/i)).toBeDefined()
  // A link that is not a claude:// session link is never handed to the computer.
  expect(w.calls.filter((c: any) => /process/.test(String(c.tool)))).toEqual([])
  await ui.unmount()
})

test("v37: the app's permission check refusing an automatic switch is retried within minutes, not given up", { timeoutMs: 30000, options: ALL_ON }, async ($, on) => {
  const app = fakeApp([{ id: 'f', isRunning: true, model: OPUS, events: '[user] go\n[assistant] Working.', refuseModel: 'Session state unavailable; cannot verify tool permissions' }])
  const rows = [row('f', { speed: speed(OPUS), fable: { step: 'Reviewer check', isGood: true, pick: 'fable', why: 'This step plans the design.' } })]
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  for (let i = 0; i < 2; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
  expect(w.sets('model', 'f').length).toBeGreaterThan(0)
  expect(app.find('f')?.model).toBe(OPUS)
  // The check passes again: a few minutes later the switch goes through by itself.
  app.find('f')!.refuseModel = ''
  for (let i = 0; i < 6 && app.find('f')?.model !== FABLE; i++) {
    await w.clock.advance(60_000)
    await settle()
  }
  expect(app.find('f')?.model).toBe(FABLE)
  await ui.unmount()
})

test('moving from the earlier build: its Ideas folder and open method are carried over once', { timeoutMs: 30000 }, async ($, on) => {
  const oldStore = JSON.stringify({
    ideas: { local_a: 100, local_b: 200, 'not-a-session': 5 },
    'idea:local_b': { on: false, at: 300 },
    'idea:local_c': { on: true, at: 400 },
    'open-method': 'rundll',
    'shared-snapshot': { rows: [] },
  })
  expect(I.oldMarks(oldStore)).toEqual({ ideas: { local_a: 100, local_c: 400 }, openMethod: 'rundll' })
  expect(I.oldMarks('not json')).toEqual({ ideas: {}, openMethod: '' })
  const app = fakeApp([
    { id: 'local_a', title: 'Old idea', events: '[user] go\n[assistant] Thinking about it.' },
    { id: 'local_z', title: 'Real work', isRunning: true, events: '[user] go\n[assistant] Working.' },
  ])
  const w = world(on, { app, store: { 'latest-code': CODE }, files: { '/.claude/plugins/store/my-sessions_inline-04afe5db51e3.json': oldStore } })
  const ui = await start($)
  await until(ui, { key: 'card-local_z' })
  for (let i = 0; i < 8; i++) await pause()
  expect(w.store.get('idea:local_a')).toMatchObject({ on: true })
  expect(w.store.get('open-method')).toBe('rundll')
  expect(w.store.get('imported-old')).toBeDefined()
  // Set aside: not on the work list.
  expect(await ui.find({ key: 'card-local_a' })).toBeUndefined()
  // Never twice: a later "bring back" is not undone by the old file.
  w.store.set('idea:local_a', { on: false, at: NOW + 1 })
  await w.clock.advance(60_000)
  for (let i = 0; i < 8; i++) await pause()
  expect(w.store.get('idea:local_a')).toMatchObject({ on: false })
  await ui.unmount()
})

// v74 (Dec 10, 2026): "It's saying that it needs an answer, but when I click on
// it, it's working." The card waited up to a minute for the next full check.
test('v74: a "needs you" card turns "working" within 20 seconds of its session starting again', SLOW, async ($, on) => {
  const ASKED = "[user] go\n[assistant] ## What's left\n**For you:** Sign in to Supabase in the Browser pane.\n\n⏳ Not yet: waiting on you"
  const app = fakeApp([{ id: 'q', title: 'Page editor remove button', events: ASKED, isRunning: false, state: 'idle' }])
  const w = world(on, { app, store: { 'latest-code': CODE } })
  await start($)
  const bucket = () => ((w.store.get('shared-snapshot') as any)?.rows ?? []).find((r: any) => r.id === 'q')?.bucket
  for (let i = 0; i < 80 && bucket() !== 'needs'; i++) await pause()
  expect(bucket()).toBe('needs')
  const s = app.find('q')!
  s.isRunning = true
  s.state = 'working'
  await w.clock.advance(20_000)
  for (let i = 0; i < 80 && bucket() !== 'working'; i++) await pause()
  expect(bucket()).toBe('working')
})

test("v83: the panel's own card leaves needs-you once the question is answered", SLOW, async ($, on) => {
  const app = fakeApp([{ id: 'local_me', title: 'Own session', state: 'working' }])
  const rows = [row('local_me', { title: 'Own session', isRunning: false, appState: 'needs_input', bucket: 'needs', forYou: 'Claude asked you something. Open it to answer.', progress: undefined })]
  // The app leaves the panel's own session out of its list.
  const handle = (e: any) => (String(e.tool).endsWith('list_sessions') ? ({ result: { text: '[]' } } as any) : app.handle(String(e.session_id) === 'self' ? { ...e, session_id: 'local_me' } : e))
  on('session.id', () => ({ value: 'cli-1' }) as any)
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Mon Dec 21' }] }) as any)
  const files = { '/AppData/Local/Claude-Data/claude-code-sessions/a/b/local_me.json': JSON.stringify({ sessionId: 'local_me', cliSessionId: 'cli-1', title: 'Own session', lastActivityAt: NOW }) }
  const w = world(on, { app: { handle }, files, store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-local_me' })
  for (let i = 0; i < 3; i++) {
    await w.clock.advance(5_000)
    await settle()
  }
  const saved = (w.store.get('shared-snapshot') as any).rows.find((r: any) => r.id === 'local_me')
  expect(saved.bucket).toBe('working')
  await ui.unmount()
})

test('v93: with no other session open the app says "No other sessions found" in words; the refresh still finishes', SLOW, async ($, on) => {
  const app = fakeApp([], { emptyWords: 'No other sessions found.' })
  const w = world(on, { app, store: { 'latest-code': CODE } })
  const ui = await start($)
  for (let i = 0; i < 80 && w.store.get('shared-snapshot') === undefined; i++) await pause()
  expect(w.store.get('shared-snapshot')).toBeDefined()
  expect(await ui.find({ text: /can't read/ })).toBeUndefined()
  await ui.unmount()
})
