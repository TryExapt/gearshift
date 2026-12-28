export type SessionRow = {
  id: string
  title: string
  link: string
  lastActivityAt: string
  isRunning: boolean
  // v68: the app's own sidebar state (working, needs_input, idle…)
  appState?: string
  isArchived: boolean
  isPinned: boolean
  group: string
  /** needs | working | someone | done | unsure | library */
  bucket: string
  /** What only the user can do, from the session's last recap. */
  forYou: string
  /** The recap's last status line (✅ / ⏳). */
  status: string
  hasRecap: boolean
  /** The session that started this one (side questions); '' for none. */
  parentId: string
  /** Status came from a quick AI read of an old session, not its own recap. */
  isGuess: boolean
  /** v51: up to 5 points from the session's latest "What we did". */
  did?: string[]
  /** v55: rough time left from a quick AI read, for sessions with no step list. */
  guess?: { at: number; minutes: number; steps: number }
  /** v90: two plain sentences for the roll call (what the session is for, where it stands), from a quick AI read. `act` is the session's last activity when it was written. */
  summary?: { at: number; act: string; text: string }
  /** v33: the user set this session aside in the Ideas folder. */
  isIdea?: boolean
  /** v65: the user put this session on hold (it waits on someone else). */
  isHold?: boolean
  /** v67: the user has typed in this session (a scheduled run they joined is their work). */
  joined?: boolean
  /** v65: when it was put on hold (kept while the mark exists). */
  holdAt?: number
  /** v65: it was on hold, and something new has happened in it since. */
  holdEnded?: boolean
  /** v65: the session's last activity as the user saw it when they pressed On hold. */
  holdSeen?: string
  /** v65: when a hold ended by itself (the "Back from On hold" note shows for a day). */
  holdEndedAt?: number
  /** The session's step list (from its task list), when it has one. */
  progress?: Progress
  /** Speed settings of a running session (v18), from the app's get_session. */
  speed?: Speed
  /** Whether the session's current step is a good job for Fable (v18). */
  fable?: FableTip
  /** v36: the model the panel switched this session to by itself, for which step; no = the app refused. */
  auto?: { step: string; model: string; no?: string }
  /** v38: the user pressed Hurry: the model they chose (Opus + fast mode); the panel never switches it back. */
  hurry?: { model: string; at: number }
  /** v79: what the app itself last reported (model and fast mode), never overlaid by a click. */
  appSpeed?: { model: string; fast: string }
  /** v71: a fresh start is under way before a switch: when it was set up, and what it switches to. */
  fresh?: { at: number; to: string }
  /** v44: the app refused to put a Hurry session on Opus or fast mode (its words); the panel keeps trying. */
  hurryNo?: string
  /** v44: how many tokens this session has been using, from its own transcript, for the cost estimate. */
  burn?: Burn
  /** v82: says "still working" while a side session it started is running. */
  childWorking?: boolean
  /** v48: the app still holds this session's Claude process (list_sessions live). */
  isLive?: boolean
  /** v48: when the panel restarted this session after Claude was reopened. */
  resumedAt?: number
  /** v48: the app refused the automatic restart (its words); the card offers Restart it. */
  resumeNo?: string
  /** v57: the app refused the panel's archive (live work); the card offers Open it to archive. */
  archiveBlocked?: boolean
}

/** v44: token use per minute of work (at normal speed) over the session's last stretch of work. */
export type Burn = {
  inPerMin: number
  outPerMin: number
  readPerMin: number
  writePerMin: number
  /** Size of the conversation Claude re-reads on each reply (tokens). */
  ctx: number
  /** v75: the part of ctx every reply carries before the thread itself (instructions, tools, project rules). */
  base?: number
  /** The session's latest reply really ran in fast mode. */
  isFast: boolean
  /** When that latest reply was (ms). */
  at: number
}

export type Speed = {
  /** on | off | cooldown | '' (not reported yet) */
  fast: string
  /** Why fast mode can't be used here; '' when it can. */
  fastBlocked: string
  model: string
  effort: string
  /** v31: started from Projects / phone (not in the left sidebar list). */
  fromElsewhere?: boolean
  /** v57: a phone or claude.ai is still connected (the app then refuses an archive from a tool). */
  remoteOn?: boolean
}

export type FableTip = {
  /** The step this tip was made for; a new step means a new check. */
  step: string
  isGood: boolean
  /** v35: the best model for this work (Dec 4, 2026); isGood = pick is fable. */
  pick?: 'sonnet' | 'opus' | 'fable'
  /** One plain line for the user: why that model fits. */
  why: string
}

export type PlanStep = {
  text: string
  /** done | now | todo */
  status: string
  /** Claude's own estimate for the step, in minutes, when it gave one. */
  minutes?: number
  startedAt?: number
  doneAt?: number
}

export type Progress = {
  steps: PlanStep[]
  /** When this step list was first made (ms). */
  startedAt: number
  /** Last change to the list (ms). */
  updatedAt: number
  /** The session's last wrap-up recap, if it came after the list. */
  recap: string
  /** The last wrap-up said it is waiting on the user. */
  isBlocked: boolean
  /** The last turn wrapped up (the list is not moving until the user replies). */
  isWrapped: boolean
}

export type Snapshot = {
  rows: SessionRow[]
  checkedAt: number
  error: string
  isLoading: boolean
  unread: number
  /** Another panel runs newer code: this one asks the user to restart Claude. */
  isOutdated?: boolean
  /** v18: changes on every shared write, so panels pick up clicks. */
  rev?: number
}

export type PanelUi = {
  /** Section id -> expanded? (missing = the section's default) */
  expanded: Record<string, boolean>
  /** How many library rows to show. */
  libraryShown: number
}

declare module 'claude-code' {
  interface PluginState {
    'gearshift': { snapshot: Shaped<Snapshot>; panel: Shaped<PanelUi> }
  }
}
