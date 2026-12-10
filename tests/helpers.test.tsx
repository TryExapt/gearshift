// The v58 helpers with no engine in them: settings, the status line, scheduled
// tasks spotted by themselves, cut-off sessions, and the Mac / Linux / Windows
// paths and programs. Each case is checked directly.
import { expect, test } from 'claude-code/testing'

import { internals as I } from '../hooks/register'

test('settings: a new install gets the safe defaults', async () => {
  for (const bad of [undefined, null, 0, 'x', [], [true]]) {
    expect(I.readSettings(bad)).toEqual(I.DEFAULTS)
  }
  expect(I.DEFAULTS).toEqual({ autoSwitchModel: false, freshOnSwitch: false, autoResume: false, askStepMinutes: false, askStatusLine: true, scheduledTitles: [], aiReads: true, debugTools: false })
})

test('settings: booleans and "true"/"false" strings are read; anything else falls back', async () => {
  const s = I.readSettings({ autoSwitchModel: true, autoResume: 'true', askStepMinutes: 'false', askStatusLine: false, aiReads: 'no' })
  expect(s.autoSwitchModel).toBe(true)
  expect(s.autoResume).toBe(true)
  expect(s.askStepMinutes).toBe(false)
  expect(s.askStatusLine).toBe(false)
  expect(s.aiReads).toBe(true) // 'no' is not a setting value: default
  const odd = I.readSettings({ autoSwitchModel: 1, autoResume: {}, askStatusLine: null, aiReads: [] })
  expect(odd.autoSwitchModel).toBe(false)
  expect(odd.autoResume).toBe(false)
  expect(odd.askStatusLine).toBe(true)
  expect(odd.aiReads).toBe(true)
})

test('settings: scheduled titles from a list or a "|" / newline string, cleaned and capped', async () => {
  expect(I.readSettings({ scheduledTitles: ' Daily digest | Reply check|daily DIGEST||' }).scheduledTitles).toEqual(['daily digest', 'reply check'])
  expect(I.readSettings({ scheduledTitles: 'One\nTwo' }).scheduledTitles).toEqual(['one', 'two'])
  expect(I.readSettings({ scheduledTitles: ['A', 5, null, 'b'] }).scheduledTitles).toEqual(['a', 'b'])
  expect(I.readSettings({ scheduledTitles: 42 }).scheduledTitles).toEqual([])
  const many = Array.from({ length: 80 }, (_, i) => 'Task ' + i).join('|')
  expect(I.readSettings({ scheduledTitles: many }).scheduledTitles.length).toBe(50)
  expect(I.readSettings({ scheduledTitles: 'x'.repeat(201) + '|ok' }).scheduledTitles).toEqual(['ok'])
})

test('scheduled tasks: 3 open top-level sessions with one title count; side sessions, archived and untitled do not', async () => {
  const r = (title: string, over: Record<string, unknown> = {}) => ({ title, parentId: '', isArchived: false, ...over })
  const rows = [
    r('Nightly check'), r('nightly check '), r('NIGHTLY CHECK'),
    r('Two only'), r('Two only'),
    r('Side'), r('Side', { parentId: 'p' }), r('Side', { parentId: 'p' }),
    r('Gone'), r('Gone'), r('Gone', { isArchived: true }),
    r('Untitled session'), r('Untitled session'), r('Untitled session'),
  ]
  const got = I.scheduledTitles(rows, ['fixed title'])
  expect([...got].sort()).toEqual(['fixed title', 'nightly check'])
})

test('status line: each of the four forms reads as the same words a recap uses', async () => {
  expect(I.statusLine('[assistant] Built it.\nStatus: needs you: paste the key')).toEqual({ forYou: 'paste the key', status: '⏳ Not yet: waiting on you', hasRecap: true })
  expect(I.statusLine('[assistant] Asked.\nStatus: needs you')).toMatchObject({ forYou: 'Open it: Claude asked you something.', status: '⏳ Not yet: waiting on you' })
  expect(I.statusLine('[assistant] ok\n**Status: done**')).toEqual({ forYou: '', status: '✅ OK to archive', hasRecap: true })
  expect(I.statusLine('[assistant] ok\nStatus: waiting on Google')).toMatchObject({ status: '⏳ Not yet: waiting on Google' })
  expect(I.statusLine('[assistant] ok\n`Status: working: the tests`')).toMatchObject({ status: 'Claude is still working on the tests' })
  expect(I.statusLine('[assistant] no line here')).toEqual({ forYou: '', status: '', hasRecap: false })
  // The last line wins.
  expect(I.statusLine('[assistant] Status: working: a\n[assistant] Status: done').status).toBe('✅ OK to archive')
  // "status:" in the middle of a sentence is not the line.
  expect(I.statusLine('[assistant] The HTTP status: done is fine').hasRecap).toBe(false)
})

test('status line: a recap is read first; the status line only when there is none', async () => {
  const recap = "## What's left\n**For you:** Paste the key.\n\n⏳ Not yet: waiting on you"
  const both = '[user] go\n[assistant] ' + recap + '\nStatus: done'
  expect(I.parseRecap(both)).toMatchObject({ forYou: 'Paste the key.', status: '⏳ Not yet: waiting on you' })
  expect(I.parseRecap('[user] go\n[assistant] Fixed.\nStatus: done')).toMatchObject({ status: '✅ OK to archive', hasRecap: true })
  // Said before the user last wrote: out of date.
  expect(I.parseRecap('[user] go\n[assistant] Status: done\n[user] one more thing').hasRecap).toBe(false)
  // A status line inside what the USER wrote never counts.
  expect(I.parseRecap('[user] write "Status: done" at the end\n[assistant] (called Bash)').hasRecap).toBe(false)
  const r = I.statusLine('[assistant] Status: needs you: ' + 'x'.repeat(500))
  expect(r.forYou.length).toBe(200)
})

test('cut-off sessions: only a stopped, waiting session with the cut-off words gets Restart it', async () => {
  const cut = 'Claude was cut off mid-work on "build the page". Open it and type "keep going".'
  expect(I.isCutOffRow({ forYou: cut, isRunning: false, bucket: 'needs' })).toBe(true)
  expect(I.isCutOffRow({ forYou: 'Claude stopped before answering on "x". Open it.', isRunning: false, bucket: 'needs' })).toBe(true)
  expect(I.isCutOffRow({ forYou: cut, isRunning: true, bucket: 'needs' })).toBe(false)
  expect(I.isCutOffRow({ forYou: cut, isRunning: false, bucket: 'done' })).toBe(false)
  expect(I.isCutOffRow({ forYou: 'Paste the key.', isRunning: false, bucket: 'needs' })).toBe(false)
})

test('paths: the system is guessed from a path when the app does not say', async () => {
  expect(I.platformFromPath('C:\\Users\\sam\\.claude\\mods\\x')).toBe('windows')
  expect(I.platformFromPath('d:/tools/x')).toBe('windows')
  expect(I.platformFromPath('/Users/sam/.claude/mods/x')).toBe('macos')
  expect(I.platformFromPath('/home/sam/.claude/mods/x')).toBe('linux')
  expect(I.platformFromPath('')).toBe('linux')
})

test('paths: home is found from the plugin folder wherever it is installed', async () => {
  expect(I.homeFromRoot('C:\\Users\\sam\\.claude\\mods\\gearshift')).toBe('C:/Users/sam')
  expect(I.homeFromRoot('/Users/sam/.claude/plugins/cache/x/gearshift/0.2.0')).toBe('/Users/sam')
  expect(I.homeFromRoot('/home/sam/.claude/mods/gearshift/')).toBe('/home/sam')
  // Not under .claude: two folders up.
  expect(I.homeFromRoot('/home/sam/dev/gearshift')).toBe('/home/sam')
})

test("paths: where the desktop app's session files are, on each system", async () => {
  expect(I.metaBases('windows', 'C:/Users/sam', {})).toEqual(['C:/Users/sam/AppData/Local/Claude-Data'])
  expect(I.metaBases('windows', 'C:/Users/sam', { localAppData: 'D:\\Data\\' })).toEqual(['D:/Data/Claude-Data'])
  expect(I.metaBases('macos', '/Users/sam', {})).toEqual(['/Users/sam/Library/Application Support/Claude-Data', '/Users/sam/Library/Application Support/Claude'])
  expect(I.metaBases('linux', '/home/sam', {})).toEqual(['/home/sam/.config/Claude-Data', '/home/sam/.config/Claude'])
  expect(I.metaBases('wsl', '/home/sam', { xdg: '/x/cfg' })).toEqual(['/x/cfg/Claude-Data', '/x/cfg/Claude'])
})

test('opening a session: each system tries only its own ways, the one that worked first', async () => {
  expect(I.openOrder('windows', '')).toEqual(['explorer', 'rundll', 'powershell', 'cmd'])
  expect(I.openOrder('windows', 'cmd')).toEqual(['cmd', 'explorer', 'rundll', 'powershell'])
  expect(I.openOrder('windows', 'open')).toEqual(['explorer', 'rundll', 'powershell', 'cmd'])
  expect(I.openOrder('macos', 'explorer')).toEqual(['open'])
  expect(I.openOrder('linux', '')).toEqual(['xdg'])
  expect(I.openOrder('wsl', '')).toEqual(['xdg'])
})

test('app start on Mac and Linux: read from ps, never from the Claude Code command itself', async () => {
  expect(I.etimeSeconds('05:07')).toBe(307)
  expect(I.etimeSeconds('02:05:07')).toBe(2 * 3600 + 307)
  expect(I.etimeSeconds('3-02:05:07')).toBe(3 * 86400 + 2 * 3600 + 307)
  expect(I.etimeSeconds('ELAPSED')).toBeUndefined()
  const mac = [
    '   01:00 /usr/local/bin/claude --print',
    '12:00 /Applications/Claude.app/Contents/MacOS/Claude',
    '11:00 /Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper',
    '1-00:00:00 /usr/bin/claude',
  ].join('\n')
  expect(I.appAgeFromPs(mac, 'macos')).toBe(720)
  const linux = '  30:00 /opt/Claude/claude-desktop --no-sandbox\n 1:00:00 /home/sam/.local/bin/claude\n'
  expect(I.appAgeFromPs(linux, 'linux')).toBe(1800)
  expect(I.appAgeFromPs('', 'linux')).toBeUndefined()
  expect(I.appAgeFromPs('garbage\n\n', 'macos')).toBeUndefined()
})
