// The parts of Gearshift with no app in them, each checked directly:
// the three buckets, the time left, what Hurry saves and costs, and the rules
// that stop a card from going back and forth.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'
import { CODE, FABLE, NOW, OPUS, SONNET, min, progress, row, speed } from './world'

const recent = () => new Date(Date.now() - 60000).toISOString()
const longAgo = () => new Date(Date.now() - 45 * 60000).toISOString()
const s = (over: Record<string, unknown> = {}) => ({ isRunning: false, isArchived: false, lastActivityAt: recent(), ...over })

test('the tests and the panel are the same code version', async () => {
  expect(I.CODE_VERSION).toBe(CODE)
})

test('buckets: every session lands in exactly one of needs / working / done', async () => {
  const cases: [string, ReturnType<typeof s>, string, string, boolean, boolean, string][] = [
    ['archived wins over everything', s({ isArchived: true, isRunning: true }), 'Do X', '⏳ Not yet: waiting on you', true, true, 'library'],
    ['running', s({ isRunning: true }), '', '', false, false, 'working'],
    ['running, but its last line waits on the user', s({ isRunning: true }), '', '⏳ Not yet: waiting on you', true, true, 'needs'],
    ['waiting on you', s(), '', '⏳ Not yet: waiting on you', true, false, 'needs'],
    ['Waiting for you: (sidebar wording)', s(), '', 'Waiting for you: your OK to merge', true, false, 'needs'],
    ['OK to archive', s(), 'Nothing right now.', '✅ OK to archive', true, false, 'done'],
    ['OK to archive wins over a For-you line', s(), 'Archive this session.', '✅ OK to archive', true, false, 'done'],
    ['Done, OK to archive (sidebar wording)', s(), '', 'Done, OK to archive: merged', true, false, 'done'],
    ['For you has something, no status', s(), 'Paste the key.', '', true, false, 'needs'],
    ['still working, recent', s(), '', '⏳ Not yet: Claude is still working on the tests', true, false, 'working'],
    ['still working, but quiet 45 min', s({ lastActivityAt: longAgo() }), '', '⏳ Not yet: Claude is still working on the tests', true, false, 'needs'],
    ['waiting on someone else, recent', s(), '', '⏳ Not yet: waiting on Google', true, false, 'waiting'],
    ['waiting on someone else, quiet 45 min (v64: still not for the user)', s({ lastActivityAt: longAgo() }), '', '⏳ Not yet: waiting on Google', true, false, 'waiting'],
    ['stopped with no recap at all', s(), '', '', false, false, 'needs'],
    // v63: "Nothing right now." plus a note is still nothing for the user.
    ['nothing right now plus a note, still working', s(), 'Nothing right now. Re-uploading comes after I report back.', '⏳ Not yet: Claude is still working on the re-voice batch', true, false, 'working'],
    ['nothing right now plus a note, waiting on others', s(), 'Nothing right now. Short 9 is waiting on you, but its question is in its own session.', '⏳ Not yet: waiting on others', true, false, 'waiting'],
    // v80 (Dec 14, 2026: "It says answer it, and there's nothing to answer"):
    // "Nothing from this session." is nothing for the user too.
    ['nothing from this session', s(), 'Nothing from this session.', '⏳ Not yet: waiting on Google', true, false, 'waiting'],
    ['none needed from you', s(), 'None needed from you.', '⏳ Not yet: waiting on Google', true, false, 'waiting'],
    ['Nothing. (short form)', s(), 'Nothing.', '⏳ Not yet: waiting on Google', true, false, 'waiting'],
    ['a real to-do that mentions nothing later', s(), 'Paste the key, nothing else.', '⏳ Not yet: waiting on Google', true, false, 'needs'],
    ['a word that only starts with nothing', s(), 'Nothingburger check: paste the key.', '', true, false, 'needs'],
  ]
  for (const [name, sess, forYou, status, hasRecap, waitingNow, want] of cases) {
    const got = I.bucketOf(sess, forYou, status, hasRecap, waitingNow)
    if (got !== want) throw new Error(`${name}: expected ${want}, got ${got}`)
  }
  expect(cases.length).toBe(21)
})

test('recap reading: only what Claude said after the user last wrote counts', async () => {
  const done = "## What's left\n**For you:** Nothing right now.\n\n✅ OK to archive"
  const waits = "## What's left\n**For you:** Your OK to merge pull request 12.\n\n⏳ Not yet: waiting on you"
  expect(I.parseRecap('[user] go\n[assistant] ' + done)).toMatchObject({ forYou: 'Nothing right now.', status: '✅ OK to archive', hasRecap: true })
  expect(I.parseRecap('[user] go\n[assistant] ' + waits)).toMatchObject({ forYou: 'Your OK to merge pull request 12.', status: '⏳ Not yet: waiting on you' })
  // He answered since: the old recap is out of date.
  expect(I.parseRecap('[user] go\n[assistant] ' + waits + '\n[user] yes merge it').hasRecap).toBe(false)
  // An agent's report is not the user.
  expect(I.parseRecap('[user] go\n[assistant] ' + waits + '\n[user] <task-notification>done</task-notification>').hasRecap).toBe(true)
  expect(I.waitingOnUserNow('[user] go\n[assistant] ' + waits)).toBe(true)
  expect(I.waitingOnUserNow('[user] go\n[assistant] ' + waits + '\n[assistant] carried on working')).toBe(false)
  expect(I.cutOffText('[user] build the page\n[assistant] (called Bash)\n[user] [Request interrupted by user]')).toMatch(/^Claude was cut off mid-work on "build the page"/)
  expect(I.cutOffText('[user] build the page\n[assistant] Built. ' + done)).toBe('')
})

test("time left: Claude's own estimates, scaled by real pace, and 40% less in fast mode", async () => {
  const p = progress() as any
  // 25 min of estimates left x pace 54/45 (trusted 45/65 of the way, v76),
  // minus the 10 min already spent on the current step.
  const left = I.minutesLeft(p, NOW)!
  expect(Math.round(left * 10) / 10).toBe(18.5)
  const r = row('a', { speed: speed(SONNET) }) as any
  expect(I.fmtMinutes(I.rowMinutesLeft(r, NOW)!)).toBe('20 min')
  // The model alone does not change the time; fast mode does.
  expect(I.rowMinutesLeft({ ...r, speed: speed(OPUS) }, NOW)).toBe(I.rowMinutesLeft(r, NOW))
  expect(I.fmtMinutes(I.rowMinutesLeft({ ...r, speed: speed(OPUS, 'on') }, NOW)!)).toBe('10 min')
  expect(I.fmtMinutes(I.rowMinutesLeft({ ...r, hurry: { model: OPUS, at: NOW } }, NOW)!)).toBe('10 min')
  // In Hurry while the app still reports fast mode "off" (busy mid-reply): still Hurry time.
  expect(I.fmtMinutes(I.rowMinutesLeft({ ...r, speed: speed(SONNET, 'off'), hurry: { model: OPUS, at: NOW } }, NOW)!)).toBe('10 min')
  expect(I.rowMinutesLeft(r, NOW, true)! / I.rowMinutesLeft(r, NOW, false)!).toBe(I.FAST_FACTOR)
  // No step list: no time. All done: zero.
  expect(I.rowMinutesLeft({ ...r, progress: undefined }, NOW)).toBeUndefined()
  const allDone = progress({ steps: p.steps.map((x: any) => ({ ...x, status: 'done', doneAt: x.doneAt ?? NOW, startedAt: x.startedAt ?? NOW })) })
  expect(I.rowMinutesLeft({ ...r, progress: allDone }, NOW)).toBe(0)
  // No estimates and nothing finished: a rough 10 minutes a step.
  const rough = progress({ steps: [{ text: 'One', status: 'now', startedAt: NOW }, { text: 'Two', status: 'todo' }] })
  expect(I.rowMinutesLeft({ ...r, progress: rough }, NOW)).toBe(20)
  expect(I.fmtMinutes(70)).toBe('1 hr 10 min')
  expect(I.fmtMinutes(2)).toBe('2 min')
})

test('what each card says: time at recommended speed, what Hurry saves, what it costs', async () => {
  const r = row('a', { speed: speed(SONNET) }) as any
  const t = I.speedTalk(r, NOW, 'sonnet')
  expect(t.time).toBe('Recommended speed: about 20 min left.')
  // No token counts yet: the price ratio (Opus fast $40 per million out, Sonnet $10).
  expect(t.offer).toBe('Hurry (Opus + fast mode): about 10 min left, saves about 10 min. Costs about 4x as much as Sonnet (estimate).')
  // Recommended Opus: fast mode is 2x Opus. Recommended Fable: the same price.
  expect(I.speedTalk({ ...r, speed: speed(OPUS) }, NOW, 'opus').cost).toBe('Costs about 2x as much as Opus')
  expect(I.speedTalk({ ...r, speed: speed(FABLE) }, NOW, 'fable').cost).toBe('Costs about the same as Fable')
  // No recommendation yet: compared with the model it is on.
  expect(I.speedTalk({ ...r, speed: speed(OPUS) }, NOW).cost).toBe('Costs about 2x as much as Opus')

  // With the session's own token use, the cost is in dollars.
  const burn = { inPerMin: 100, outPerMin: 2000, readPerMin: 400000, writePerMin: 10000, ctx: 150000, isFast: false, at: NOW }
  const withBurn = { ...r, burn }
  // 18.5 min x ($0.4008 - $0.1002 a minute) + one re-read of 150,000 tokens ($2.39) = $7.93.
  expect(Math.round(I.hurryExtra(withBurn, NOW, 'sonnet')! * 100) / 100).toBe(7.93)
  expect(I.speedTalk(withBurn, NOW, 'sonnet').offer).toBe('Hurry (Opus + fast mode): about 10 min left, saves about 10 min. Costs about $8 more than Sonnet (estimate).')
  // Already in Hurry: no switching cost any more.
  const inHurry = { ...withBurn, hurry: { model: OPUS, at: NOW } }
  expect(Math.round(I.hurryExtra(inHurry, NOW, 'sonnet')! * 100) / 100).toBe(5.55)
  const on = I.speedTalk(inHurry, NOW, 'sonnet')
  expect(on.on).toBe('Hurry speed: about 10 min left. Recommended speed would be about 20 min, so Hurry saves about 10 min.')
  expect(on.onCost).toBe('Costs about $6 more than Sonnet for the rest of this work (estimate). Hurry stays on until you press Back to recommended.')
  // Nothing to go on: no made-up number.
  expect(I.hurryExtra({ ...withBurn, burn: { ...burn, inPerMin: 0, outPerMin: 0, readPerMin: 0, writePerMin: 0 } }, NOW, 'sonnet')).toBeUndefined()
  expect(I.hurryExtra({ ...withBurn, progress: undefined }, NOW, 'sonnet')).toBeUndefined()
  expect(I.fmtMoney(0.6)).toBe('$1')
  expect(I.fmtMoney(7.73)).toBe('$8')
  expect(I.fmtMoney(43)).toBe('$45')

  // No step list: it says so, and Hurry still names its price.
  const bare = I.speedTalk({ ...r, progress: undefined }, NOW, 'sonnet')
  expect(bare.time).toBe("No time estimate yet: the panel is still reading this work (about a minute).")
  expect(bare.offer).toBe('Hurry (Opus + fast mode): replies come up to 2.5x faster. Costs about 4x as much as Sonnet (estimate).')
  expect(I.speedTalk({ ...r, progress: undefined, hurry: { model: OPUS, at: NOW } }, NOW, 'sonnet').on).toBe(
    "Hurry speed: Opus with fast mode, replies up to 2.5x faster. No time estimate yet: the panel is still reading this work (about a minute).",
  )
  // Almost done: nothing to save.
  const last = progress({ steps: [{ text: 'One', status: 'done', minutes: 5, startedAt: min(6), doneAt: min(1) }, { text: 'Two', status: 'now', minutes: 2, startedAt: min(1) }] })
  expect(I.speedTalk({ ...r, progress: last }, NOW, 'sonnet').offer).toBe('Hurry (Opus + fast mode): too little left to save time. Costs about 4x as much as Sonnet (estimate).')
  // Their own /fast, no Hurry: the time line says fast mode is on.
  expect(I.speedTalk({ ...r, speed: speed(SONNET, 'on') }, NOW, 'sonnet').time).toBe('Fast mode is on: about 10 min left (about 20 min without it).')
  // A rough guess is labelled.
  const rough = progress({ steps: [{ text: 'One', status: 'now', startedAt: NOW }, { text: 'Two', status: 'todo' }] })
  expect(I.speedTalk({ ...r, progress: rough }, NOW, 'sonnet').time).toBe('Recommended speed: about 20 min left (rough guess).')
})

test('token use is read from the transcript: one count per reply, fast replies known', async () => {
  const line = (id: string, t: number, out: number, speedName: string) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: new Date(t).toISOString(),
      isSidechain: false,
      message: { id, model: OPUS, content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 90000, output_tokens: out, speed: speedName } },
    })
  const a = I.usageOfLine(line('msg_1', min(4), 500, 'standard'))!
  expect(a).toMatchObject({ id: 'msg_1', u: { t: min(4), inTok: 10, outTok: 500, read: 90000, write: 1000, isFast: false } })
  expect(I.usageOfLine(line('msg_2', min(2), 700, 'fast'))!.u.isFast).toBe(true)
  // Not a reply, a side agent's reply, or text that merely mentions usage: ignored.
  expect(I.usageOfLine(JSON.stringify({ type: 'user', timestamp: new Date(NOW).toISOString(), message: { content: 'the "usage":{ word' } }))).toBeUndefined()
  expect(I.usageOfLine(line('msg_3', NOW, 1, 'fast').replace('"isSidechain":false', '"isSidechain":true'))).toBeUndefined()
  expect(I.usageOfLine('not json at all')).toBeUndefined()

  const burn = I.burnOf([a.u, { ...a.u, t: min(2), outTok: 700 }, { ...a.u, t: min(1), outTok: 300 }])!
  // 1 + 2 + 1 = 4 minutes of work.
  expect(burn).toMatchObject({ outPerMin: 375, readPerMin: 67500, ctx: 91010, isFast: false, at: min(1) })
  // A long wait (on the user, on a test run) is not work: it counts as 3 minutes at most.
  const gap = I.burnOf([{ ...a.u, t: min(40) }, { ...a.u, t: min(1) }])!
  expect(gap.outPerMin).toBe(250)
  // The last reply ran in fast mode.
  expect(I.burnOf([a.u, { ...a.u, t: min(1), isFast: true }])!.isFast).toBe(true)
  expect(I.burnOf([])).toBeUndefined()
})

test('a click holds until the app shows it, but never forever', async () => {
  const r = row('a', { isRunning: false, lastActivityAt: 'T1' }) as any
  const p = (ago: number, act = 'T0') => ({ v: 'on', at: NOW - ago * 60000, act })
  // The app shows the same: nothing to hold.
  expect(I.keeps(p(1), 'on', r, NOW)).toBe(false)
  // First 10 minutes: their click wins over what the app reports.
  expect(I.keeps(p(9), 'off', r, NOW)).toBe(true)
  expect(I.keeps(p(11), 'off', r, NOW)).toBe(false)
  // Nothing happened in the session since the click: held up to 30 minutes, not forever
  // (so a restart of Claude, which resets every session, is noticed).
  expect(I.keeps(p(25, 'T1'), 'off', r, NOW)).toBe(true)
  expect(I.keeps(p(35, 'T1'), 'off', r, NOW)).toBe(false)
  // Busy mid-reply (the app holds the switch until the reply ends): held up to an hour.
  expect(I.keeps(p(45), 'off', { ...r, isRunning: true }, NOW)).toBe(true)
  expect(I.keeps(p(65), 'off', { ...r, isRunning: true }, NOW)).toBe(false)
  expect(I.keeps(undefined, 'off', r, NOW)).toBe(false)
})

test('the app saying no is told apart from the app saying yes', async () => {
  expect(I.denyText({ result: { text: 'Model set.' } })).toBe('')
  expect(I.denyText({ result: { text: 'Fast mode takes the setting when it next reads input.' } })).toBe('')
  expect(I.denyText({ deny: 'Destructive or Unwanted Actions' })).toBe('Destructive or Unwanted Actions')
  expect(I.denyText({ result: { text: '(Session state unavailable; cannot verify tool permissions.)', isError: true } })).toMatch(/cannot verify/)
  expect(I.denyText({ result: { text: 'Error: no such session' } })).toMatch(/^Error/)
  expect(I.denyText({ result: { text: '{"ok":false,"reason":"not allowed here"}' } })).toBe('not allowed here')
  expect(I.denyText(undefined)).toBe('')
})

test('one best model per card, and a finished card only leaves Fable', async () => {
  const tip = (pick: string, step = 'Reviewer check') => ({ step, isGood: pick === 'fable', pick, why: 'This work is routine.' })
  const r = row('a', { speed: speed(OPUS), fable: tip('sonnet') }) as any
  expect(I.bestPick(r)).toMatchObject({ want: 'sonnet', why: 'This work is routine.', isStuck: false })
  // A verdict about an earlier step is not used.
  expect(I.bestPick({ ...r, fable: tip('sonnet', 'Some earlier step') })).toBeUndefined()
  // Finished: only "leave Fable"; otherwise nothing.
  expect(I.bestPick({ ...r, bucket: 'done', speed: speed(FABLE) })).toMatchObject({ want: 'opus' })
  expect(I.bestPick({ ...r, bucket: 'done', speed: speed(SONNET) })).toBeUndefined()
  // A step that only looks stuck is offered, never switched by itself.
  expect(I.bestPick({ ...r, fable: { step: 'Reviewer check', isGood: true, pick: 'fable', why: 'Claude has been on this step for 45 min. A stronger model may finish it sooner.' } })!.isStuck).toBe(true)
})

test("the step list is rebuilt from the session's own plan calls", async () => {
  const p = I.replay([
    { t: min(30), name: 'update_plan', input: { scope: 'new_task', items: [{ content: 'One', status: 'in_progress', minutes: 10 }, { content: 'Two', status: 'pending', minutes: 20 }] } },
    { t: min(18), name: 'update_plan', input: { advance: true } },
  ])!
  expect(p.steps.map(x => x.status)).toEqual(['done', 'now'])
  expect(p.steps[0]).toMatchObject({ startedAt: min(30), doneAt: min(18), minutes: 10 })
  // 20 min estimate x pace 12/10 (trusted 10/30 of the way, v76), minus 18 min spent = 3 min.
  expect(Math.round(I.minutesLeft(p, NOW)!)).toBe(3)
  const wrapped = I.replay([
    { t: min(30), name: 'update_plan', input: { items: [{ content: 'One', status: 'in_progress' }] } },
    { t: min(5), name: 'wrap_up', input: { recap: 'Waiting for you: your OK.', ask: 'OK?' } },
  ])!
  expect(wrapped).toMatchObject({ isWrapped: true, isBlocked: true })
  expect(wrapped.steps[0]!.status).toBe('now')
  const finished = I.replay([
    { t: min(30), name: 'update_plan', input: { items: [{ content: 'One', status: 'in_progress' }] } },
    { t: min(5), name: 'wrap_up', input: { recap: 'Done, OK to archive: all merged.' } },
  ])!
  expect(finished.steps[0]!.status).toBe('done')
})

test('sorting: ideas and old sessions leave the work list; tiles count only work', async () => {
  const rows = [
    row('w', {}),
    row('n', { isRunning: false, bucket: 'needs' }),
    row('d', { isRunning: false, bucket: 'done' }),
    row('i', { isRunning: false, bucket: 'needs', isIdea: true }),
    row('o', { isRunning: false, bucket: 'needs', lastActivityAt: new Date(NOW - 3 * 86400000).toISOString() }),
    row('x', { isRunning: false, isArchived: true, bucket: 'library' }),
    row('auto', { isRunning: false, bucket: 'done', title: 'Daily digest' }),
  ] as any[]
  const v = I.sortOut(rows, NOW, ['daily digest'])
  expect(v.work.map(r => r.id)).toEqual(['n', 'w', 'd'])
  expect(v.ideas.map(r => r.id)).toEqual(['i'])
  expect(v.older.map(r => r.id)).toEqual(['o'])
  expect(v.archived.map(r => r.id)).toEqual(['x'])
  expect(v.autos.map(a => a.title)).toEqual(['Daily digest'])
})

test('v67: a scheduled run the user typed in is their work: counted as working, needs you or ready to archive', async () => {
  const rows = [
    row('busy', { title: 'Daily digest', joined: true }),
    row('finished', { title: 'Daily digest', joined: true, isRunning: false, bucket: 'done' }),
    row('alone', { title: 'Daily digest', isRunning: false, bucket: 'done' }),
    row('aloneBusy', { title: 'Daily digest' }),
  ] as any[]
  const v = I.sortOut(rows, NOW, ['daily digest'])
  expect(v.work.map(r => r.id).sort()).toEqual(['busy', 'finished'])
  expect(v.work.filter(r => r.bucket === 'working').length).toBe(1)
  expect(v.work.filter(r => r.bucket === 'done').length).toBe(1)
  expect(v.autos[0]!.runs.map(r => r.id).sort()).toEqual(['alone', 'aloneBusy'])
})

test('v67: only a message the user typed counts as joining a scheduled run', async () => {
  const line = (text: unknown, over: Record<string, unknown> = {}) => JSON.stringify({ type: 'user', timestamp: '2026-12-08T13:00:00Z', message: { role: 'user', content: text }, ...over })
  expect(I.isTypedLine(line('I just synced all the skills.'))).toBe(true)
  expect(I.isTypedLine(line([{ type: 'text', text: 'Yes, then merge' }]))).toBe(true)
  expect(I.isTypedLine(line('<scheduled-task name="daily-digest">Run the digest</scheduled-task>'))).toBe(false)
  expect(I.isTypedLine(line('<local-command-stdout>Set model</local-command-stdout>'))).toBe(false)
  expect(I.isTypedLine(line('[Request interrupted by user for tool use]'))).toBe(false)
  expect(I.isTypedLine(line('Another Claude session sent a message: hello', { isMeta: true }))).toBe(false)
  expect(I.isTypedLine(line('The app was quit while you were working. Carry on.'))).toBe(false)
  expect(I.isTypedLine(line('A side question', { isSidechain: true }))).toBe(false)
  expect(I.isTypedLine(line([{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]))).toBe(false)
  expect(I.isTypedLine('{"type":"user" broken')).toBe(false)
})

test('order: least time left on top across needs-you and working, no time after, finished at the bottom', async () => {
  const tail = (n: number) => progress({ steps: [{ text: 'Now', status: 'now', minutes: n, startedAt: NOW }] })
  const rows = [
    row('done', { bucket: 'done', isRunning: false }),
    row('long', { progress: tail(40) }),
    row('none', { progress: undefined }),
    row('short', { progress: tail(5) }),
    row('needs', { bucket: 'needs', isRunning: false }),
    row('mid', { progress: tail(15) }),
  ] as any
  const ids = I.sortOut(rows, NOW).work.map((r: any) => r.id)
  expect(ids.join(',')).toBe('short,mid,needs,long,none,done')
  // A time that changes moves the card.
  rows[1].progress = tail(1)
  expect(I.sortOut(rows, NOW).work.map((r: any) => r.id).join(',')).toBe('long,short,mid,needs,none,done')
})

test('order: a working card with 1 min goes above needs-you cards with more time (v48)', async () => {
  const tail = (n: number) => progress({ steps: [{ text: 'Now', status: 'now', minutes: n, startedAt: NOW }] })
  const rows = [
    row('n25', { bucket: 'needs', isRunning: false, progress: tail(25) }),
    row('n5', { bucket: 'needs', isRunning: false, progress: tail(5) }),
    row('nNone', { bucket: 'needs', isRunning: false, progress: undefined }),
    row('w1', { progress: tail(1) }),
  ] as any
  expect(I.sortOut(rows, NOW).work.map((r: any) => r.id).join(',')).toBe('w1,n5,n25,nNone')
})

test('auto-restart: only work the quit cut off, stopped before Claude started, within 3 hours (v48)', async () => {
  // How a cut-off transcript ends.
  expect(I.endsCutOff('[user] fix it\n[assistant] (called Bash)')).toBe(true)
  expect(I.endsCutOff('[user] fix it\n[assistant] (called Bash)\n[result] ok')).toBe(true)
  expect(I.endsCutOff('[user] fix it\n[user] [Request interrupted by user]')).toBe(true)
  expect(I.endsCutOff('[assistant] done\n[user] The app was quit while you were working. Please continue from where you left off.')).toBe(true)
  expect(I.endsCutOff('[assistant] waiting\n[user] <task-notification><status>stopped</status></task-notification>')).toBe(true)
  // Claude answered, or the task finished: nothing to restart.
  expect(I.endsCutOff('[user] fix it\n[assistant] Fixed. ✅ OK to archive')).toBe(false)
  expect(I.endsCutOff('[assistant] waiting\n[user] <task-notification><status>completed</status></task-notification>')).toBe(false)
  expect(I.endsCutOff('')).toBe(false)

  const start = NOW
  const at = (m: number) => new Date(start - m * 60000).toISOString()
  const r = (over: Record<string, unknown>) => row('x', { bucket: 'needs', isRunning: false, isLive: false, lastActivityAt: at(5), ...over }) as any
  expect(I.isResumeCandidate(r({}), start, 'me')).toBe(true)
  // The user stopped it after Claude started: left alone.
  expect(I.isResumeCandidate(r({ lastActivityAt: new Date(start + 60000).toISOString() }), start, 'me')).toBe(false)
  // Older than 3 hours before the start.
  expect(I.isResumeCandidate(r({ lastActivityAt: at(200) }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ isRunning: true }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ isLive: true }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ isArchived: true }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ isIdea: true }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ id: 'me' }), start, 'me')).toBe(false)
  expect(I.isResumeCandidate(r({ title: 'Daily digest' }), start, 'me', new Set(['daily digest']))).toBe(false)
  // App start unknown: never guess.
  expect(I.isResumeCandidate(r({}), 0, 'me')).toBe(false)
})

test('v51: "What we did" points for the done card, at most 5, plain text', async () => {
  const recap = "## What we did\n- Fixed **login** bug\n- Added [tests](a.ts:3)\n* Three\n- Four\n- Five\n- Six\n\n## What's left\n**For you:** Nothing right now.\n\n✅ OK to archive"
  expect(I.parseDid('[user] go\n[assistant] ' + recap)).toEqual(['Fixed login bug', 'Added tests', 'Three', 'Four', 'Five'])
  expect(I.parseDid('[user] go\n[assistant] no recap here')).toEqual([])
})

// v55 guard (Dec 5, 2026: "put something into place so it doesn't happen
// again"): a working card ALWAYS gets a time left and a Hurry comparison, with
// or without the app's step list.
test('v55: no step list -> rough guess still gives time left and what Hurry saves', async () => {
  const r = row('a', { speed: speed(SONNET), progress: undefined, guess: { at: min(5), minutes: 35, steps: 3 } }) as any
  expect(I.guessLeft(r, NOW)).toBe(30)
  const t = I.speedTalk(r, NOW, 'sonnet')
  expect(t.time).toBe('Recommended speed: about 30 min left (rough guess).')
  expect(t.offer).toMatch(/^Hurry \(Opus \+ fast mode\): about \d+ min left, saves about \d+ min\./)
  expect(t.on).toMatch(/^Hurry speed: about \d+ min left \(rough guess\)\. Recommended speed would be about 30 min, so Hurry saves about/)
  // A guess never goes below 2 minutes while it is still running, and a step list wins over it.
  expect(I.guessLeft({ ...r, guess: { at: min(90), minutes: 35, steps: 3 } }, NOW)).toBe(2)
  expect(I.guessLeft({ ...r, progress: row('b').progress }, NOW)).toBeUndefined()
  // Only running, working cards with no step list are read.
  expect(I.needsEta({ ...r, bucket: 'working' })).toBe(true)
  expect(I.needsEta({ ...r, bucket: 'needs' })).toBe(false)
  expect(I.needsEta({ ...r, progress: row('b').progress })).toBe(false)
})

// v68 (Dec 9, 2026): "It says it needs me… but it's running." The user had
// answered the question card; the old "waiting on you" recap and a quick AI
// read made earlier kept the card on "needs you" while Claude was building.
test('v68: a running session is never needs you because of an old recap or AI read', async () => {
  const old = "## What's left\n**For you:** sign in as hello@ and confirm.\n\n⏳ Not yet: waiting on you"
  const ev = '[user] plan it\n[assistant] ' + old + '\n[user] What questions do you have for me?\n[assistant] (called AskUserQuestion)\n[assistant] (called mcp__ccd_turn__update_plan)\n[assistant] Still building: writing the code now.'
  expect(I.parseRecap(ev).hasRecap).toBe(false)
  expect(I.waitingOnUserNow(ev)).toBe(false)
  const base = { isArchived: false, lastActivityAt: new Date().toISOString() }
  // The app says working: working, even if the session list's isRunning blinks off.
  expect(I.bucketOf({ ...base, isRunning: false, appState: 'working' }, '', '', false)).toBe('working')
  // The app says a question card is open: needs you, even while running.
  expect(I.bucketOf({ ...base, isRunning: true, appState: 'needs_input' }, '', '', false)).toBe('needs')
  // An AI read that says needs_you never sticks to a running row.
  const row: any = { ...base, id: 'x', isRunning: true, appState: 'working', bucket: 'working', forYou: '', status: '', hasRecap: false }
  I.applyAi(row, { at: base.lastActivityAt, state: 'needs_you', forYou: 'Approve the plan', waitingOn: '' })
  expect(row.bucket).toBe('working')
  expect(row.forYou).toBe('')
})

// v70 (Dec 9, 2026): "It says waiting for me, answer, yet it's working." The
// card was the panel's OWN session: the app leaves it out of list_sessions, so
// the panel guessed from a turn flag that a reload or a mid-turn message lost.
// The app's own word ("self") wins; the turnOpenAt mark in its file comes next.
test('v70: the panel\'s own session is working whenever the app or its file says a turn is open', async () => {
  expect(I.selfIsRunning('working', false, undefined)).toBe(true)
  expect(I.selfIsRunning('needs_input', true, 123)).toBe(false)
  expect(I.selfIsRunning('idle', true, 123)).toBe(false)
  // App unreachable: the file's open-turn mark is enough, even with the flag lost.
  expect(I.selfIsRunning('', false, 1796843462490)).toBe(true)
  expect(I.selfIsRunning('', true, undefined)).toBe(true)
  expect(I.selfIsRunning('', false, undefined)).toBe(false)
  // And a working own card with no recap yet lands in working, not needs you.
  const own = { isRunning: I.selfIsRunning('', false, 1796843462490), isArchived: false, lastActivityAt: new Date().toISOString(), appState: 'working' }
  expect(I.bucketOf(own, '', '', false, false)).toBe('working')
  // Working per the app beats an old waiting-on-you line too.
  expect(I.bucketOf(own, 'Answer it', '⏳ Not yet: waiting on you', true, true)).toBe('working')
})

// v76 (Dec 11, 2026): a real plan with six steps. Steps 1
// and 2 (3 and 10 min) were checked off together 13 min in; the panel charged
// all 13 min to the 3-minute step, stretched the 105 min left by 2.5x and
// showed 4 hrs 20 min. Claude's own sum was 1 hr 45 min.
test('time left: steps checked off together share the time, and one short step does not stretch the rest', async () => {
  const t0 = min(30)
  const t1 = t0 + 13 * 60000
  const items = (a: string, b: string, c: string) => [
    { content: 'Check for existing editor session', status: a, minutes: 3 },
    { content: 'Create worktree and find editor code', status: b, minutes: 10 },
    { content: 'Fix #1: auto-refresh preview after save', status: c, minutes: 20 },
    { content: 'Fix #3: change wording on import page', status: 'pending', minutes: 25 },
    { content: 'Add picture-size choice to editor', status: 'pending', minutes: 35 },
    { content: 'Test, push branch, share preview', status: 'pending', minutes: 25 },
  ]
  const p = I.replay([
    { t: t0, name: 'update_plan', input: { scope: 'continuation', items: items('in_progress', 'pending', 'pending') } },
    { t: t1, name: 'update_plan', input: { scope: 'continuation', items: items('completed', 'completed', 'in_progress') } },
  ])!
  const took = p.steps.slice(0, 2).map(x => Math.round(((x.doneAt! - x.startedAt!) / 60000) * 10) / 10)
  expect(took).toEqual([3, 10])
  // Right after the update: Claude's 105 min, not 262.
  expect(Math.round(I.minutesLeft(p, t1)!)).toBe(105)
  // The same split works for done: [1, 2] in one call.
  const q = I.replay([
    { t: t0, name: 'update_plan', input: { scope: 'continuation', items: items('in_progress', 'pending', 'pending') } },
    { t: t1, name: 'update_plan', input: { done: [1, 2], start: 3 } },
  ])!
  expect(Math.round(I.minutesLeft(q, t1)!)).toBe(105)
  // A single short step that really ran long moves the rest only a little.
  const r = I.replay([
    { t: t0, name: 'update_plan', input: { scope: 'continuation', items: items('in_progress', 'pending', 'pending') } },
    { t: t1, name: 'update_plan', input: { advance: true } },
  ])!
  expect(I.minutesLeft(r, t1)!).toBeLessThan(160)
})

// v78 (Dec 14, 2026): a real recap from a scheduled check. It stopped with
// approved work not started; the card said "Answer it" with "It stopped before
// finishing", which read as a contradiction with "Not yet: Claude still has…".
test('v78: a stopped session whose last line says Claude still has work says so, and how to restart it', async () => {
  const recap = "[user] Yes, merge 301\n[assistant] Pull request 301 is merged.\n\n## What we did\n- Merged the record to main.\n\n## What's left\n**For you:** Nothing right now.\n**For me (Claude):** These five are approved but not started:\n1. Compare the website.\n\n⏳ Not yet: Claude still has the five approved items to do"
  const r = I.parseRecap(recap)
  expect(r).toMatchObject({ forYou: 'Nothing right now.', status: '⏳ Not yet: Claude still has the five approved items to do' })
  const idle = s({ appState: 'idle' })
  expect(I.bucketOf(idle, r.forYou, r.status, true)).toBe('needs')
  const card = row('x', { isRunning: false, bucket: 'needs', forYou: r.forYou, status: r.status, hasRecap: true, progress: undefined })
  expect(I.detail(card)).toBe('Claude stopped, but says it still has the five approved items to do. Open it and type "keep going".')
  // While it is really running, it is working, whatever the old line says.
  expect(I.bucketOf(s({ isRunning: true, appState: 'working' }), r.forYou, r.status, true)).toBe('working')
  // Other wordings, and the ones that must stay as they were.
  expect(I.claudeOwes('⏳ Not yet: Claude is still working on pull request 192.')).toBe('still working on pull request 192')
  expect(I.claudeOwes('⏳ Not yet: waiting on Google')).toBe('')
  expect(I.claudeOwes('⏳ Not yet: waiting on you')).toBe('')
  const stale = row('y', { isRunning: false, bucket: 'needs', forYou: '', status: '⏳ Not yet: Claude is still working on the tests', hasRecap: true, progress: undefined, lastActivityAt: longAgo() })
  expect(I.detail(stale)).toBe('It said it was still working but has gone quiet. Open it to check.')
  const plain = row('z', { isRunning: false, bucket: 'needs', forYou: '', status: '', hasRecap: true, progress: undefined })
  expect(I.detail(plain)).toBe('It stopped before finishing. Open it to check.')
})

test('v82: "still working" while its own side session runs is working, not needs you', () => {
  const old = new Date(Date.now() - 41 * 60000).toISOString()
  const parent = row('p', { isRunning: false, bucket: 'needs', forYou: '', status: '⏳ Not yet: Claude is still working on piece 0', hasRecap: true, progress: undefined, lastActivityAt: old, parentId: '' })
  const child = row('c', { isRunning: true, appState: 'working', bucket: 'working', forYou: '', status: '', hasRecap: false, progress: undefined, parentId: 'p' })
  const out = I.liftWaitingParents([parent, child])
  expect(out[0]!.bucket).toBe('working')
  expect(I.detail(out[0]!)).toBe('Its side session is doing this: piece 0. Nothing for you to do yet.')
  // The side session stops: back to the old rule, so a really stuck session still asks.
  const stopped = I.liftWaitingParents([out[0]!, { ...child, isRunning: false, appState: 'idle' }])
  expect(stopped[0]!.bucket).toBe('needs')
  expect(stopped[0]!.childWorking).toBe(undefined)
  // A real question in the parent always stays needs you.
  const asked = I.liftWaitingParents([{ ...parent, forYou: 'Pick a color.' }, child])
  expect(asked[0]!.bucket).toBe('needs')
})

test('v84: "OK to archive" while its own side session runs is working, not ready to archive', () => {
  const parent = row('p', { isRunning: false, appState: 'idle', bucket: 'done', forYou: 'Nothing right now.', status: '✅ OK to archive', hasRecap: true, progress: undefined, parentId: '' })
  const child = row('c', { isRunning: true, appState: 'working', bucket: 'working', forYou: '', status: '', hasRecap: false, progress: undefined, parentId: 'p' })
  const out = I.liftWaitingParents([parent, child])
  expect(out[0]!.bucket).toBe('working')
  expect(out[0]!.childWorking).toBe(true)
  // The side session finishes: ready to archive again.
  const after = I.liftWaitingParents([out[0]!, { ...child, isRunning: false, appState: 'idle' }])
  expect(after[0]!.bucket).toBe('done')
  expect(after[0]!.childWorking).toBe(undefined)
})

// v85 (Dec 16, 2026): the real recap behind "unable to stop it".
test('v85: a to-do that only points at another session is not needs you', () => {
  const real = 'Answer the card in the [lead session](#local_11111111-2222-3333-4444-555555555555).'
  const status = '⏳ Not yet: waiting on the test and your answer in the lead session'
  const idle = { ...s({ appState: 'idle' }), id: 'local_me' }
  expect(I.bucketOf(idle, real, status, true)).toBe('waiting')
  expect(I.bucketOf(idle, real, '⏳ Not yet: waiting on you', true)).toBe('waiting')
  // A question really open in this session always counts.
  expect(I.bucketOf({ ...idle, appState: 'needs_input' }, real, status, true)).toBe('needs')
  const card = row('local_me', { isRunning: false, bucket: 'waiting', forYou: real, status, hasRecap: true, progress: undefined })
  expect(I.detail(card)).toBe('Its question is in another session. Nothing to answer here.')
  // Anything else to do, its own link, or no link: still needs you.
  for (const t of [
    real + ' Call Google.',
    '- ' + real + ' - Pick a logo.',
    'Answer the card in the [lead session](#local_a) and call Google.',
    'Answer the card in [this session](#local_me).',
    'Answer the card in the lead session.',
    'Archive the [lead session](#local_a).',
  ]) expect(I.bucketOf(idle, t, '⏳ Not yet: waiting on you', true)).toBe('needs')
  // A link's address never shows on a card.
  expect(I.detail({ ...card, bucket: 'needs', forYou: 'Archive the [lead session](#local_a).' })).toBe('Archive the lead session.')
})

// v86 (Dec 17, 2026: every working card said "All 4 steps done" and showed no
// time or Hurry saving): a spent step list on a card that is still working
// falls back to the quick AI read instead of showing 0 left.
test('v86: a working card whose step list is all checked off still gets a time left', async () => {
  const done = progress({ isWrapped: true, steps: [{ text: 'a', status: 'done', minutes: 5, startedAt: min(30), doneAt: min(20) }] })
  const r = row('spent', { bucket: 'working', isRunning: false, progress: done, guess: { at: NOW, minutes: 20, steps: 2 } })
  expect(I.planSpent(r)).toBe(true)
  expect(I.fmtMinutes(I.rowMinutesLeft(r, NOW)!)).toBe('20 min')
  expect(I.speedTalk(r, NOW, 'sonnet').time).toBe('Recommended speed: about 20 min left (rough guess).')
  // A finished card (not working) is unchanged: nothing left.
  expect(I.rowMinutesLeft({ ...r, bucket: 'done' }, NOW)).toBe(0)
})

test('order v88: the sort toggle flips the timed cards; no time and finished stay at the bottom', async () => {
  const tail = (n: number) => progress({ steps: [{ text: 'Now', status: 'now', minutes: n, startedAt: NOW }] })
  const rows = [
    row('done', { bucket: 'done', isRunning: false }),
    row('long', { progress: tail(40) }),
    row('none', { progress: undefined }),
    row('short', { progress: tail(5) }),
    row('mid', { progress: tail(15) }),
  ] as any
  expect(I.sortOut(rows, NOW, [], false).work.map((r: any) => r.id).join(',')).toBe('short,mid,long,none,done')
  expect(I.sortOut(rows, NOW, [], true).work.map((r: any) => r.id).join(',')).toBe('long,mid,short,none,done')
})
