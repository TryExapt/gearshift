// What every Gearshift test stands on: a store in memory that the test can
// read and change (as another open panel would), a clock the test moves, and a
// small stand-in for the Claude app (its session list and its speed switches).
import { mock } from 'claude-code/testing'

export const CODE = 93
// Settings with every automatic action on: how the panel worked up to v57, and
// how its owner's own copy is set. A new install starts from DEFAULTS instead.
export const ALL_ON = { autoSwitchModel: true, autoResume: true, askStepMinutes: true, askStatusLine: false, scheduledTitles: 'Daily digest|Reply check', aiReads: true }
export const NOW = Date.parse('2026-12-05T12:00:00Z')
export const min = (m: number) => NOW - m * 60000
export const pause = () => new Promise(r => (globalThis as any).setTimeout(r, 15))

export const OPUS = 'claude-opus-5-5'
export const SONNET = 'claude-sonnet-5-5'
export const FABLE = 'claude-fable-5-2'

// Six steps, three done, 25 minutes of estimates left: about 20 min at normal
// speed and about 10 min in fast mode (see the time-left tests).
export const steps = [
  { text: 'Read how the invite works', status: 'done', minutes: 10, startedAt: min(64), doneAt: min(48) },
  { text: 'Build the invite tool', status: 'done', minutes: 20, startedAt: min(48), doneAt: min(25) },
  { text: 'Test it on the test database', status: 'done', minutes: 15, startedAt: min(25), doneAt: min(10) },
  { text: 'Reviewer check', status: 'now', minutes: 10, startedAt: min(10) },
  { text: 'Invite the first tester', status: 'todo', minutes: 5 },
  { text: 'Update the beta list and docs', status: 'todo', minutes: 10 },
]

export const progress = (over: Record<string, unknown> = {}) => ({
  steps: JSON.parse(JSON.stringify(steps)),
  startedAt: min(60),
  updatedAt: min(10),
  recap: '',
  isBlocked: false,
  isWrapped: false,
  ...over,
})

export const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: 'Session ' + id,
  link: '',
  lastActivityAt: new Date(min(1)).toISOString(),
  isRunning: true,
  isArchived: false,
  isPinned: false,
  group: '',
  bucket: 'working',
  forYou: '',
  status: '',
  hasRecap: false,
  parentId: '',
  isGuess: false,
  progress: progress(),
  ...over,
})

export const speed = (model: string, fast = 'off') => ({ fast, fastBlocked: '', model, effort: 'medium' })

export const shared = (rows: unknown[], over: Record<string, unknown> = {}) => ({ checkedAt: NOW, unread: 0, codeVersion: CODE, rows, ...over })

export const PANE = {
  plugin: 'gearshift',
  component: 'Pane',
  requestId: 'gearshift',
  props: { title: 'Gearshift', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// One session as the Claude app knows it.
export type Sess = {
  id: string
  title?: string
  isRunning?: boolean
  isArchived?: boolean
  /** The app's sidebar state (working, needs_input, idle…). */
  state?: string
  lastActivityAt?: string
  model?: string
  fast?: boolean
  /** The text list_events gives back. */
  events?: string
  /** Busy mid-reply: the app takes a switch only when the reply ends, and reports the old setting until then. */
  busy?: boolean
  heldModel?: string
  heldFast?: boolean
  /** The app's words when it refuses the switch; '' or missing = it allows it. */
  refuseModel?: string
  refuseFast?: string
  /** The app's words when it refuses an archive. */
  refuseArchive?: string
  /** The app's words when it refuses a message to the session. */
  refuseMessage?: string
}

const DONE = "## What we did\n- Things.\n\n## What's left\n**For you:** Nothing right now.\n\n✅ OK to archive"

export function fakeApp(list: Sess[], opts: { emptyWords?: string } = {}) {
  const find = (id: string) => list.find(s => s.id === id)
  const text = (t: string, isError = false) => ({ result: { text: t, ...(isError ? { isError: true } : {}) } }) as any
  const handle = (e: any) => {
    const tool = String(e.tool)
    if (tool.endsWith('list_sessions')) {
      if (opts.emptyWords !== undefined && !list.some(s => (e.include_archived ? true : !s.isArchived))) return text(opts.emptyWords)
      return text(
        JSON.stringify(
          list
            .filter(s => (e.include_archived ? true : !s.isArchived))
            .map(s => ({
              sessionId: s.id,
              title: s.title ?? 'Session ' + s.id,
              link: 'claude://claude.ai/epitaxy/' + s.id,
              lastActivityAt: s.lastActivityAt ?? new Date(min(1)).toISOString(),
              isRunning: s.isRunning === true,
              isArchived: s.isArchived === true,
              ...(s.state ? { state: s.state } : {}),
            })),
        ),
      )
    }
    const s = find(String(e.session_id))
    if (tool.endsWith('list_events')) return text(s?.events ?? '[user] go\n[assistant] ' + DONE)
    if (tool.endsWith('get_session')) {
      if (!s) return text('Error: no such session', true)
      return text(JSON.stringify({ sessionId: s.id, model: s.model ?? SONNET, effort: 'medium', fastMode: { state: s.fast ? 'on' : 'off' }, ...(s.state ? { state: s.state } : {}) }))
    }
    if (tool.endsWith('set_session_model')) {
      if (!s) return text('Error: no such session', true)
      if (s.refuseModel) return text(s.refuseModel, true)
      if (s.busy) s.heldModel = e.model
      else s.model = e.model
      return text('Model set.')
    }
    if (tool.endsWith('unarchive_session')) {
      if (s) s.isArchived = false
      return text('Brought back.')
    }
    if (tool.endsWith('archive_session') && !tool.endsWith('unarchive_session')) {
      if (s?.refuseArchive) return text(s.refuseArchive, true)
      if (s) s.isArchived = true
      return text('Archived.')
    }
    if (tool.endsWith('send_message')) {
      if (!s) return text('Error: no such session', true)
      if (s.refuseMessage) return text(s.refuseMessage, true)
      return text('Sent.')
    }
    if (tool.endsWith('set_session_fast_mode')) {
      if (!s) return text('Error: no such session', true)
      if (s.refuseFast) return text(s.refuseFast, true)
      if (s.busy) s.heldFast = e.enabled === true
      else s.fast = e.enabled === true
      return text(s.busy ? 'Fast mode takes the setting when it next reads input.' : 'Fast mode set.')
    }
    return text('[]')
  }
  // The reply under way ends: the app takes the switches it was holding.
  const finishReply = (id: string) => {
    const s = find(id)
    if (!s) return
    s.busy = false
    if (s.heldModel !== undefined) s.model = s.heldModel
    if (s.heldFast !== undefined) s.fast = s.heldFast
    s.heldModel = undefined
    s.heldFast = undefined
  }
  // Quitting and reopening Claude: every session is back on its usual model, fast mode off.
  const restart = (usual = SONNET) => {
    for (const s of list) {
      s.model = usual
      s.fast = false
      s.busy = false
      s.isRunning = false
      s.heldModel = undefined
      s.heldFast = undefined
    }
  }
  return { list, handle, find, finishReply, restart }
}

export type World = ReturnType<typeof world>

export function world(on: any, opts: { store?: Record<string, unknown>; app?: { handle: (e: any) => any; [k: string]: any }; files?: Record<string, string>; now?: number; model?: (e: any) => any } = {}) {
  const store = new Map<string, unknown>(Object.entries(opts.store ?? { 'latest-code': CODE }))
  const copy = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
  const calls: any[] = []
  const toasts: string[] = []
  const files = opts.files ?? {}
  on('command.register', () => ({ value: { command: 'gearshift' } }))
  on('tool.register', () => ({ value: {} }) as any)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(typeof e === 'string' ? e : String(e?.text ?? e?.message ?? JSON.stringify(e)))
    return { value: undefined } as any
  })
  const clock = mock.clock(on, { now: opts.now ?? NOW })
  // A fake home, so tests never read the real ~/.claude of whoever runs them.
  on('env.get', (_: unknown, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? 'C:/Users/test' : undefined }) as any)
  on('store.get', (_: unknown, e: any) => ({ value: copy(store.get(e.key)) }) as any)
  on('store.set', (_: unknown, e: any) => {
    if (e.value === undefined) throw new Error('the store refuses undefined')
    store.set(e.key, copy(e.value))
    return { value: undefined } as any
  })
  on('store.delete', (_: unknown, e: any) => {
    store.delete(e.key)
    return { value: undefined } as any
  })
  const flags = { failStore: false, turnRunning: false }
  on('store.keys', () => {
    if (flags.failStore) throw new Error('store unreadable')
    return { value: [...store.keys()] } as any
  })
  const modelCalls: any[] = []
  on('model.complete', async (_: unknown, e: any) => {
    modelCalls.push(e)
    return { value: opts.model ? await opts.model(e) : { isAnswered: false, text: '' } } as any
  })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  // Claude Code's own compact: refused while a reply is under way.
  const compacts: any[] = []
  on('session.compact', (_: unknown, e: any) => {
    if (flags.turnRunning) return { skip: 'a turn is running' } as any
    compacts.push(e)
    return { messages: [] } as any
  })
  // Files: every path the test names exists; folders are listed from them.
  // Test files are named the Windows way (/AppData/Local/...); on Mac and Linux the
  // panel looks under its own app-data folder, so those are read as the same place.
  const norm = (p: string) => String(p).replace(/\\/g, '/').replace(/\/Library\/Application Support\/|\/\.config\//, '/AppData/Local/')
  const hit = (p: string) => Object.keys(files).find(k => norm(p).endsWith(k))
  on('fs.list', (_: unknown, e: any) => {
    const dir = norm(e.path ?? e.dir ?? '')
    const seen = new Map<string, string>()
    for (const k of Object.keys(files)) {
      const at = k.indexOf(dir.replace(/^.*?(\/AppData\/|\/\.claude\/)/, '$1'))
      if (at !== 0) continue
      const rest = k.slice(dir.replace(/^.*?(\/AppData\/|\/\.claude\/)/, '$1').length).replace(/^\//, '')
      if (rest === '') continue
      const name = rest.split('/')[0]!
      seen.set(name, rest.includes('/') ? 'dir' : 'file')
    }
    return { value: [...seen].map(([name, kind]) => ({ name, kind })) } as any
  })
  on('fs.exists', (_: unknown, e: any) => {
    const p = norm(e.path ?? '').replace(/^.*?(\/AppData\/|\/\.claude\/)/, '$1')
    return { value: Object.keys(files).some(k => k === p || k.startsWith(p + '/')) } as any
  })
  on('fs.stat', (_: unknown, e: any) => {
    const k = hit(e.path ?? '')
    if (k === undefined) throw new Error('no such file: ' + String(e.path))
    return { value: { size: files[k]!.length, mtimeMs: files[k]!.length, kind: 'file' } } as any
  })
  on('fs.read', (_: unknown, e: any) => {
    const k = hit(e.path ?? '')
    if (k === undefined) throw new Error('no such file: ' + String(e.path))
    const off = Number(e.offset ?? e.options?.offset ?? 0)
    const len = e.length ?? e.options?.length
    return { value: len === undefined ? files[k]! : files[k]!.slice(off, off + Number(len)) } as any
  })
  on('tool.call', async (_: unknown, e: any) => {
    calls.push(e)
    if (opts.app) return await opts.app.handle(e)
    // With no stand-in app: switches work, and a session reports the model its
    // row in the shared list says (nothing, if it has none).
    if (/get_session$/.test(e.tool)) {
      const sp = ((store.get('shared-snapshot') as any)?.rows ?? []).find((r: any) => r.id === (e.session_id ?? e.input?.session_id))?.speed
      if (sp) return { result: { text: JSON.stringify({ model: sp.model, fastMode: { state: sp.fast === 'on' ? 'on' : 'off' } }) } } as any
    }
    return { result: { text: /set_session/.test(e.tool) ? 'Done.' : '[]' } } as any
  })
  const sets = (kind: 'model' | 'fast', id?: string) =>
    calls.filter(c => (kind === 'model' ? /set_session_model$/ : /set_session_fast_mode$/).test(c.tool) && (id === undefined || c.session_id === id))
  return { store, calls, toasts, clock, sets, files, flags, modelCalls, compacts }
}

// Waits until the drawing shows (or stops showing) something.
export async function until(ui: any, query: Record<string, unknown>, want = true): Promise<any> {
  for (let i = 0; i < 80; i++) {
    const got = await ui.find(query)
    if ((got !== undefined) === want) return got
    await pause()
  }
  return ui.find(query)
}

export async function start($: any) {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  return $.ui.mount({ ...PANE, surface: 'desktop' })
}
