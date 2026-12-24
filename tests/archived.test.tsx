// v89 (Dec 23, 2026): a session archived in the app kept showing as "ready to
// archive". A panel in a session that had gone quiet held an old list, and when
// its stalled refresh finished it stamped that old list with the finish time,
// so every other panel took it as the newest.
import { expect, test } from 'claude-code/testing'

import { ALL_ON, CODE, NOW, fakeApp, min, row, shared, start, until, world } from './world'

const SLOW = { timeoutMs: 30000, options: ALL_ON }
const DONE_ROW = { isRunning: false, bucket: 'done', status: '✅ OK to archive', hasRecap: true, progress: undefined }

test('v89: a card archived in the app leaves the list at the next quick check', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'gone', isArchived: true, lastActivityAt: new Date(min(3)).toISOString() },
    { id: 'open', isRunning: true, state: 'working', lastActivityAt: new Date(min(1)).toISOString() },
  ])
  const rows = [row('gone', DONE_ROW), row('open')]
  const w = world(on, { app, store: { 'shared-snapshot': shared(rows), 'latest-code': CODE } })
  const ui = await start($)
  await until(ui, { key: 'card-gone' })
  for (let i = 0; i < 6 && (await ui.find({ key: 'card-gone' })) !== undefined; i++) {
    await w.clock.advance(5_000)
    await until(ui, { key: 'card-gone' }, false)
  }
  expect(await ui.find({ key: 'card-gone' })).toBeUndefined()
  const sh = w.store.get('shared-snapshot') as any
  expect(sh.rows.find((r: any) => r.id === 'gone')?.isArchived).toBe(true)
  await ui.unmount()
})

test('v89: a refresh never writes its older list over a newer one from another panel', SLOW, async ($, on) => {
  const app = fakeApp([
    { id: 'gone', isArchived: false, lastActivityAt: new Date(min(3)).toISOString() },
    { id: 'open', isRunning: true, state: 'working', lastActivityAt: new Date(min(1)).toISOString() },
  ])
  // While this panel reads its sessions, another panel checks later, after
  // 'gone' was archived, and shares that newer list.
  const newer = shared([row('gone', { ...DONE_ROW, isArchived: true, bucket: 'library' }), row('open')], { checkedAt: NOW + 30_000, rev: NOW + 30_000 })
  let store: Map<string, unknown> | undefined
  let isShared = false
  const handle = (e: any) => {
    if (!isShared && String(e.tool).endsWith('list_events') && store) {
      isShared = true
      store.set('shared-snapshot', JSON.parse(JSON.stringify(newer)))
    }
    return app.handle(e)
  }
  const w = world(on, { app: { handle }, store: { 'latest-code': CODE } })
  store = w.store
  const ui = await start($)
  for (let i = 0; i < 80 && !isShared; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  expect(isShared).toBe(true)
  await until(ui, { key: 'card-open' })
  for (let i = 0; i < 40; i++) await new Promise(r => (globalThis as any).setTimeout(r, 15))
  const sh = w.store.get('shared-snapshot') as any
  expect(sh.checkedAt).toBe(NOW + 30_000)
  expect(sh.rows.find((r: any) => r.id === 'gone')?.isArchived).toBe(true)
  expect(await ui.find({ key: 'card-gone' })).toBeUndefined()
  await ui.unmount()
})
