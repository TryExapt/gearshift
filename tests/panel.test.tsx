// The panel as the user sees it: count boxes, progress bars, one clear action per
// card, the speed area (recommended model, time left, Hurry) and the Ideas folder.
import { expect, test } from 'claude-code/testing'

import { ALL_ON, CODE, FABLE, NOW, OPUS, PANE, SONNET, min, progress, row, shared, speed, start, steps, until, world } from './world'

// These tests replay many minutes of panel life; the 5 s default is too tight on a busy PC.
const SLOW = { timeoutMs: 30000, options: ALL_ON }

test('counts, progress bars, one clear button per card, count boxes filter', SLOW, async ($, on) => {
  const rows = [
    row('a', {}),
    row('b', {
      isRunning: false,
      bucket: 'needs',
      link: 'claude://claude.ai/epitaxy/local_b',
      forYou: 'OK to email Sam her invite.',
      status: '⏳ Not yet: waiting on you',
      progress: progress({ updatedAt: min(5), recap: 'Waiting for you: OK to email Sam.', isBlocked: true, isWrapped: true }),
    }),
    row('c', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined }),
  ]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await until(ui, { type: 'Text', text: /^Step [0-9]+ of/ })
    // The count boxes.
    expect(await ui.find({ key: 'tile-btn-needs' })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^needs you$/ }))?.text).toBe('needs you')
    // Progress bars, one quiet line each.
    expect((await ui.find({ type: 'Text', text: /^Step 4 of 6/ }))?.text).toMatch(/^Step 4 of 6 · about [0-9]+ min left$/)
    expect(await ui.find({ type: 'Text', text: /steps done|Paused at/ })).toBeUndefined()
    // One clear action per card.
    expect((await ui.find({ type: 'Text', text: /^Answer it/ }))?.text).toBe('Answer it →')
    expect((await ui.find({ type: 'Text', text: /^What to do:/ }))?.text).toBe('What to do: OK to email Sam her invite.')
    expect(await ui.find({ key: 'go-b' })).toBeDefined()
    // v81: the count says which session is asking, right under the tiles.
    expect(await ui.find({ key: 'who-b' })).toBeDefined()
    expect(await ui.find({ key: 'who-go-b' })).toBeDefined()
    expect(await ui.find({ key: 'who-a' })).toBeUndefined()
    expect(await ui.find({ key: 'arch-c' })).toBeDefined()
    expect(await ui.find({ key: 'go-a' })).toBeUndefined()
    await ui.unmount()
  }

  // Pressing "need you" shows only those; "Show all" brings the rest back.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await until(ui, { key: 'card-a' })
  await ui.press({ key: 'tile-btn-needs' })
  await until(ui, { key: 'card-a' }, false)
  expect(await ui.find({ key: 'card-a' })).toBeUndefined()
  expect(await ui.find({ key: 'card-b' })).toBeDefined()
  await ui.press({ key: 'show-all' })
  expect(await until(ui, { key: 'card-a' })).toBeDefined()
  await ui.unmount()
})

const tip = (pick: string, why: string, step = 'Reviewer check') => ({ step, isGood: pick === 'fable', pick, why })

test('speed area: best model switched for you, time left, what Hurry saves and costs', SLOW, async ($, on) => {
  const rows = [
    // f: a Fable job on Opus -> switched to Fable by the panel.
    row('f', { link: 'claude://claude.ai/epitaxy/local_f', speed: speed(OPUS), fable: tip('fable', 'This step plans the site design.') }),
    // g: their own fast mode on Fable.
    row('g', { speed: speed(FABLE, 'on') }),
    // n: on Opus, not judged yet.
    row('n', { speed: speed(OPUS) }),
    // s: waiting on the user, routine work, on Fable -> never moved off Fable by itself.
    row('s', { isRunning: false, bucket: 'needs', progress: undefined, forYou: 'Your OK to merge pull request 86.', speed: speed(FABLE), fable: tip('sonnet', 'This work is a routine merge.', 'Your OK to merge pull request 86.') }),
    // i: finished.
    row('i', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, speed: speed(OPUS) }),
    // k: they turned fast mode on themselves (/fast) on Sonnet; the best pick is Fable -> left alone.
    row('k', { speed: speed(SONNET, 'on'), fable: tip('fable', 'This step plans the site design.') }),
    // u: in Hurry (Opus + fast); the best pick is Sonnet -> never switched back.
    row('u', { speed: speed(OPUS, 'on'), fable: tip('sonnet', 'This work is routine.'), hurry: { model: OPUS, at: NOW } }),
  ]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'hurry:u': { model: OPUS, at: NOW } } })
  const ui = await start($)
  await until(ui, { type: 'Text', text: /^You're on Fable because/ })

  // f: switched to Fable with no click, and the card says why.
  expect(w.sets('model', 'f')[0]).toMatchObject({ session_id: 'f', model: FABLE })
  expect(await ui.find({ key: 'fable-on-f' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^You're on Fable because/ }))?.text).toBe("You're on Fable because it's the right model for this work (switched for you). This step plans the site design.")
  // s: stays on Fable; the card says so and offers the switch; Hurry still offered.
  await until(ui, { type: 'Text', text: /^Staying on Fable/ })
  expect(w.sets('model', 's')).toHaveLength(0)
  expect((await ui.find({ type: 'Text', text: /^Staying on Fable/ }))?.text).toBe('Staying on Fable: Gearshift never moves a session off Fable by itself. If this is not design work, Sonnet would do: This work is a routine merge.')
  expect(await ui.find({ key: 'model-on-s' })).toBeDefined()
  expect(await ui.find({ key: 'hurry-on-s' })).toBeDefined()

  // n: thing 1, the time left at the recommended speed; thing 2, what Hurry saves and costs.
  expect(await ui.find({ key: 'hurry-on-n' })).toBeDefined()
  expect(await ui.find({ key: 'model-on-n' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Recommended speed: about 20 min left.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Hurry (Opus + fast mode): about 10 min left, saves about 10 min. Costs about 2x as much as Opus (estimate).' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Step 4 of 6 · about 20 min left' })).toBeDefined()
  // The old extra lines are gone.
  expect(await ui.find({ type: 'Text', text: /in a rush|uses your Claude usage faster|won't switch it back/ })).toBeUndefined()
  // g: their own fast mode -> its way back.
  expect(await ui.find({ key: 'fast-off-g' })).toBeDefined()
  // i: finished -> nothing to speed up.
  expect(await ui.find({ key: 'hurry-on-i' })).toBeUndefined()
  // k: their own /fast -> model left alone, the recommendation still shown.
  expect(w.sets('model', 'k').length).toBe(0)
  expect(await ui.find({ type: 'Text', text: /^Recommended: Fable\. .*leaves the model as you set it\.$/ })).toBeDefined()

  // u: thing 3, Hurry is on: the tag, the time at Hurry speed, the cost, the way back, the recommendation.
  expect(w.sets('model', 'u').length).toBe(0)
  expect(await ui.find({ type: 'Text', text: '🚀 Hurry is on' })).toBeDefined()
  expect((await ui.find({ key: 'hurry-off-u' }))?.props?.label).toBe('Back to recommended (Sonnet)')
  expect(await ui.find({ key: 'hurry-on-u' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Hurry speed: about 10 min left. Recommended speed would be about 20 min, so Hurry saves about 10 min.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Costs about 4x as much as Sonnet for the rest of this work (estimate). Hurry stays on until you press Back to recommended.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Recommended: Sonnet. This work is routine.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Step 4 of 6 · about 10 min left' })).toBeDefined()

  // Only f was switched (to Fable); k, s and u never.
  expect(w.sets('model').length).toBe(1)
  await ui.unmount()
})

test('turn-off tips: finished, routine step, almost done', SLOW, async ($, on) => {
  const lastStep = steps.map((s, i) => (i < steps.length - 1 ? { ...s, status: 'done', doneAt: s.doneAt ?? min(3), startedAt: s.startedAt ?? min(5) } : { ...s, status: 'now', minutes: 2, startedAt: min(1) }))
  const rows = [
    row('j', { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, speed: speed(FABLE, 'on') }),
    row('k', { speed: speed(FABLE), fable: tip('opus', '') }),
    // On Fable, waiting on the user, no step list -> still judged.
    row('p', { isRunning: false, bucket: 'needs', progress: undefined, forYou: 'Tell Claude what to do next.', speed: speed(FABLE), fable: tip('opus', '', 'Tell Claude what to do next.') }),
    // On Fable and judged worth it -> says why.
    row('q', { speed: speed(FABLE), fable: tip('fable', 'This step plans the site design.') }),
    // On Fable, not judged yet -> "Checking".
    row('r', { title: 'Unjudged', progress: undefined, speed: speed(FABLE) }),
    // Fast mode on, about 2 minutes left -> turn it off.
    row('m', { speed: speed(OPUS, 'on'), progress: progress({ steps: JSON.parse(JSON.stringify(lastStep)), updatedAt: min(1) }) }),
  ]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-k' })
  const label = async (key: string) => (await ui.find({ key }))?.props?.label
  // j: finished but still fast and on Fable -> turn fast mode off; its own fast mode means the model is left alone.
  expect(await label('fast-off-j')).toBe('⚡ Turn off fast mode now')
  expect(await ui.find({ type: 'Text', text: /^Good time to turn off fast mode: the work is finished/ })).toBeDefined()
  expect(w.sets('model', 'j').length).toBe(0)
  // k and p: on Fable, judged "not Fable" -> left on Fable, with a button.
  await until(ui, { key: 'model-on-k' })
  expect(w.sets('model', 'k')).toHaveLength(0)
  expect(w.sets('model', 'p')).toHaveLength(0)
  expect(await ui.find({ key: 'model-on-p' })).toBeDefined()
  // q: Fable is the best model and it is on Fable -> says so, no button.
  expect(await ui.find({ key: 'fable-on-q' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^You're on Fable because it's the right model for this work\. This step plans the site design\./ })).toBeDefined()
  // r: not judged yet -> checking.
  expect(await ui.find({ type: 'Text', text: /^Checking which model fits this work best/ })).toBeDefined()
  // m: fast mode on, about 2 minutes left -> turn it off.
  expect(await label('fast-off-m')).toBe('⚡ Turn off fast mode now')
  await ui.unmount()
})

test('Ideas folder: a session set aside leaves the work list and the counts, and comes back', SLOW, async ($, on) => {
  const rows = [row('a', {}), row('i', { isRunning: false, bucket: 'needs', forYou: 'Pick a name.', status: '⏳ Not yet: waiting on you', isIdea: true, progress: undefined })]
  // "i" was put in Ideas before v44 (the old single list).
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, ideas: { i: NOW - 1000 } } })
  const ui = await start($)
  await until(ui, { key: 'card-a' })
  // The set-aside session has no card and isn't counted as needing the user.
  expect(await ui.find({ key: 'card-i' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /Ideas folder/ }))?.text).toBe('▸ 💡 Ideas folder (1)')
  // Open the folder and bring it back.
  await ui.press({ key: 'toggle-ideas' })
  await until(ui, { key: 'idea-back-i' })
  await ui.press({ key: 'idea-back-i' })
  expect(await until(ui, { key: 'card-i' })).toBeDefined()
  expect(w.store.get('idea:i')).toMatchObject({ on: false })
  expect(w.store.get('ideas')).toEqual({})
  // The "ideas" box is a shortcut to the folder.
  await ui.press({ key: 'tile-btn-ideas' })
  await until(ui, { key: 'card-a' }, false)
  expect(await ui.find({ type: 'Text', text: /^No ideas saved yet/ })).toBeDefined()
  await ui.press({ key: 'show-all' })
  await until(ui, { key: 'card-a' })
  // Set a working session aside from its card.
  await ui.press({ key: 'idea-a' })
  await until(ui, { key: 'card-a' }, false)
  expect(await ui.find({ key: 'card-a' })).toBeUndefined()
  expect(w.store.get('idea:a')).toMatchObject({ on: true })

  // Another panel shares a list made before that click (no Ideas mark on "a"): the card stays away.
  w.store.set('shared-snapshot', shared([row('a', {}), row('i', { isRunning: false, bucket: 'needs', forYou: 'Pick a name.', status: '⏳ Not yet: waiting on you', progress: undefined })], { rev: NOW + 5000 }))
  await w.clock.advance(20000)
  expect(await ui.find({ key: 'card-a' })).toBeUndefined()
  expect(await until(ui, { key: 'card-i' })).toBeDefined()
  await ui.press({ key: 'tile-btn-ideas' })
  expect(await until(ui, { key: 'idea-back-a' })).toBeDefined()
  await ui.unmount()
})

test('v51: done card lists what the session did; the archived count opens the archived list', SLOW, async ($, on) => {
  const rows = [
    row('d', { isRunning: false, bucket: 'done', status: '✅ OK to archive', hasRecap: true, did: ['Fixed the login bug', 'Added tests'], progress: undefined }),
    row('z', { isRunning: false, isArchived: true, bucket: 'library', progress: undefined }),
  ]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-d' })
  expect(await ui.find({ type: 'Text', text: '1. Fixed the login bug' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'WHAT THIS SESSION DID' })).toBeDefined()
  await ui.press({ key: 'tile-btn-archived' })
  expect(await until(ui, { key: 'unarch-z' })).toBeDefined()
  expect(await ui.find({ key: 'card-d' })).toBeUndefined()
  await ui.press({ key: 'show-all' })
  await until(ui, { key: 'card-d' })
  await ui.unmount()
})

test('v54: a working card with no steps still says something on its right side', SLOW, async ($, on) => {
  const rows = [row('w', { progress: undefined, did: ['Patched the top bar'] })]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-w' })
  expect(await ui.find({ type: 'Text', text: 'Claude is working on it. No steps listed yet.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'DONE SO FAR' })).toBeDefined()
  await ui.unmount()
})

// v55 guard on screen: a running, working card with no step list (a side session)
// still shows the time left (rough guess) and what Hurry saves and costs.
test('v55: no step list but a rough guess -> the card shows time left and the Hurry line', SLOW, async ($, on) => {
  const guess = { at: min(5), minutes: 35, steps: 3 }
  const rows = [row('e', { progress: undefined, speed: speed(OPUS), guess })]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'eta:e': guess } })
  const ui = await start($)
  await until(ui, { key: 'card-e' })
  expect(await until(ui, { type: 'Text', text: 'Recommended speed: about 30 min left (rough guess).' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Hurry (Opus + fast mode): about 20 min left, saves about 10 min. Costs about 2x as much as Opus (estimate).' })).toBeDefined()
  expect(await ui.find({ key: 'hurry-on-e' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^No time estimate yet/ })).toBeUndefined()
  await ui.unmount()
})

// v56 guard (Dec 5, 2026: a session flipped Sonnet/Opus 7 times after a restart):
// once the panel switched a session by itself, a new subject with another pick
// waits 15 minutes before it switches that session again.
test('v56: no back-and-forth: an automatic switch holds 15 minutes, whatever the subject', SLOW, async ($, on) => {
  const rows = [row('x', { speed: speed(SONNET), fable: tip('opus', 'This work is fixing a bug.') })]
  const w = world(on, {
    store: { 'shared-snapshot': shared(rows), 'latest-code': CODE, 'auto-model:x': { step: 'Quit Claude and reopen it.', model: SONNET, at: min(2) } },
  })
  const ui = await start($)
  await until(ui, { key: 'card-x' })
  for (let i = 0; i < 20; i++) await (globalThis as any).Promise.resolve()
  await w.clock.advance(20000)
  await until(ui, { key: 'card-x' })
  expect(w.sets('model', 'x').length).toBe(0)
  // 15 minutes after the last switch: the new pick goes through, once.
  await w.clock.advance(14 * 60000)
  w.store.set('shared-snapshot', shared(rows, { checkedAt: NOW + 14 * 60000 + 20000, rev: NOW + 14 * 60000 + 20000 }))
  await w.clock.advance(20000)
  for (let i = 0; i < 80 && w.sets('model', 'x').length === 0; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  expect(w.sets('model', 'x')[0]).toMatchObject({ session_id: 'x', model: OPUS })
  expect(w.sets('model', 'x').length).toBe(1)
  await ui.unmount()
})

test('v57: a finished session started from a phone or claude.ai offers "Open it to archive" (the app blocks a tool archive); others keep "Archive it"', SLOW, async ($, on) => {
  const done = { isRunning: false, bucket: 'done', status: '✅ OK to archive', progress: undefined, lastActivityAt: new Date(min(1)).toISOString() }
  const rows = [
    row('p', { ...done, link: 'claude://claude.ai/epitaxy/local_p', speed: { ...speed(OPUS), fromElsewhere: true, remoteOn: true } }),
    row('d', { ...done, link: 'claude://claude.ai/epitaxy/local_d', speed: speed(OPUS) }),
  ]
  world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-p' })
  expect((await ui.find({ type: 'Text', text: /^Open it to archive$/ }))?.text).toBe('Open it to archive')
  expect((await ui.find({ type: 'Text', text: /^Archive it$/ }))?.text).toBe('Archive it')
  await ui.unmount()
})

test('v88: the sort toggle flips the card order, is remembered, and reaches the other panels', SLOW, async ($, on) => {
  const tail = (n: number) => progress({ steps: [{ text: 'Now', status: 'now', minutes: n, startedAt: NOW }] })
  const rows = [row('quick', { progress: tail(5) }), row('slow', { progress: tail(40) })]
  const w = world(on, { store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-slow' })
  const order = async () => {
    const all = (await ui.findAll({ type: 'Text', text: /^Session (quick|slow)$/ })) as any[]
    // v90: each name is drawn twice, in the roll call and then on its card.
    // Both lists must be in the same order; the card half is what is compared.
    const names = all.map(n => String(n.text).replace('Session ', ''))
    const half = names.length / 2
    expect(names.slice(0, half).join(',')).toBe(names.slice(half).join(','))
    return names.slice(half).join(',')
  }
  expect(await order()).toBe('quick,slow')
  expect(await ui.find({ key: 'sort-long' })).toBeDefined()
  await ui.press({ key: 'sort-long' })
  for (let i = 0; i < 80 && (await order()) !== 'slow,quick'; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  expect(await order()).toBe('slow,quick')
  expect(w.store.get('sort-longest')).toBe(true)
  await ui.press({ key: 'sort-short' })
  for (let i = 0; i < 80 && (await order()) !== 'quick,slow'; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  expect(await order()).toBe('quick,slow')
  expect(w.store.get('sort-longest')).toBe(false)
  await ui.unmount()
})
