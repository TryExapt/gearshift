# Gearshift

**An unofficial mod for Claude Code, by Exapt.** Free and open source (MIT license).

Gearshift is a side panel for people who run several Claude Code sessions at once. It helps with two everyday problems.

![Gearshift panel showing sample sessions: one needs you, one working, one ready to archive](docs/screenshot.png)

**Quick install** (Claude Code 2.1.335 or newer): `/plugin install gearshift --marketplace TryExapt/gearshift`, then type `/gearshift` in the desktop app's Code tab. More under [Install](#install).

If Gearshift saves you time, a ⭐ star on this page helps other Claude Code users find it.

## 1. "Is it worth paying more to finish faster?"

Every session that is still working gets a **Hurry** button. Before you press it, Gearshift shows both options side by side:

- **Recommended:** about how long the work has left on the setup that fits the job.
- **Hurry (Opus with fast mode):** about how long it would take instead, how much time that saves, and roughly how much more it costs.

You decide if the time saved is worth it. Hurry stays on until you press **Back to recommended**. Costs are estimates.

## 2. "What is each of my sessions doing?"

With several sessions running, it is easy to lose track of which one is waiting for you. Gearshift shows every session at a glance, sorted into three groups:

- **Needs you:** Claude asked you something or is waiting for your answer, with one line on what to do.
- **Working:** Claude is still busy, with its step and about how long is left.
- **Done:** finished and ready to archive.

A **Sort by time left** toggle above the list puts the sessions closest to done first (**Shortest first**) or the longest jobs first (**Longest first**). Every panel remembers your choice.

![The Sort by time left toggle, with Longest first selected](docs/sort-toggle.png)

No more digging through tabs to find the one that needs you. If a session is listed there and you have nothing to answer, press **Nothing to answer**: it goes under **on hold** until something new happens in it.

**Roll call:** between the counts and the cards, one line per open session: its name, two plain sentences on what it is for and where it stands, its model and its time left. The totals sit on top: how many sessions, how long until all are done, and all the work added up. **Hide the list** folds it down to the totals.

**On hold:** a session that is waiting on someone else (a client, a reviewer) is not really working. Press **⏸ On hold** on its card and it leaves the list and the counts. It is one click away under **on hold**, and it comes back by itself as soon as something new happens in it.

## Also: the right model for each job

Gearshift reads what each session is doing and recommends the model that fits it, with a one-line reason and a button to switch. It never switches by itself unless you turn that on in the settings, and even then it never moves a session off Fable by itself.

## Install

You need Claude Code 2.1.335 or newer. In a terminal session of Claude Code, type:

```
/plugin install gearshift --marketplace TryExapt/gearshift
```

Answer `y` to add the marketplace, then pick where to install it (for you only, or for a project). Then open the Claude desktop app, go to its Code tab, and type `/gearshift` to open the panel.

Gearshift runs in the Claude desktop app (its Code tab) on Windows and Mac: the app gives it the session list it reads. Linux has no official desktop app, so Linux is untested.

## Try it with sample sessions

Type `/gearshift demo` to see three sample sessions ("Build landing page", "Fix contact form", "Write blog post") instead of your own. Its buttons change nothing real, so it is safe for screen recordings. Type `/gearshift demo off` to go back.

## Settings

Open `/config` and find Gearshift. A new install is careful: it recommends, and you press the buttons.

| Setting | New install | What it does |
| --- | --- | --- |
| Switch models by itself | Off | Puts each session on the recommended model without asking. |
| Start fresh when switching models | Off | Before a model or fast mode switch on a long thread (about 60,000 tokens or more), the thread is first shrunk to a summary of what still matters. See "Start fresh" below. |
| Restart cut-off sessions after a quit | Off | After you reopen Claude, tells sessions the quit cut off to carry on. Off: their card offers **Restart it**. |
| Ask Claude for step times | Off | Adds one line to Claude's instructions asking for minutes per step, for a better time left. |
| Ask Claude for a status line | On | Adds one line asking Claude to end each reply with a short "Status:" line Gearshift reads. |
| Scheduled task titles | Empty | Titles to fold away as automatic tasks. Titles shared by 3 or more open sessions are found by themselves. |
| Quick AI reads | On | Small, low-cost model calls on your own Claude account for where an old session stands, the roll call's two-sentence summaries, rough time left and the best model. Off: no model calls at all. |

If a value in your settings file is the wrong kind (for example text where on/off is expected), Claude Code refuses to load the mod and names the setting. Fix it in `/config`.

## Start fresh when switching models

Claude keeps a low-cost memory of each thread, but only for the model and speed it is on. The first reply after you switch model, or turn fast mode on or off, re-reads the whole thread at full price. In a long thread that is real money, and every later reply keeps re-reading all of it.

With **Start fresh when switching models** on, a switch Gearshift makes on a long thread (its buttons, Hurry, or the automatic switch) goes like this:

1. Between replies, the session's own copy of Gearshift shrinks the thread with Claude Code's built-in compact (what `/compact` does). The summary is told to keep the goal, what is done, the steps left, the files and decisions that matter, and anything waiting on you.
2. Gearshift then switches the model or speed.

Short threads just switch as before. If the thread could not be shrunk within 15 minutes (the session is closed, or busy in one long reply), it is switched the usual way. A switch you make in the app's own model menu is not covered: Gearshift only sees its own switches.

A summary leaves some detail from the old conversation behind. That is the trade for the saving.

## What it reads and changes

- **Reads:** your session list and recent messages through the Claude app's own session tools; the session files Claude Code and the Claude desktop app keep on your computer (for step lists, time left and token use).
- **Changes another session only when you press a button** (switch model, Hurry, fast mode, archive, restart), or when you turn on the matching setting.
- **Internet:** Gearshift sends nothing anywhere itself. The only outside calls are the Claude app's own tools, Claude model calls when "Quick AI reads" is on, and the program your computer uses to open a session link.
- Text inside your sessions is treated as data only; it never changes what the panel does.

## Not affiliated with Anthropic

Gearshift is an independent mod. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are Anthropic's names.

Provided as-is, with no warranty or support.

Made by Exapt — [www.TryExapt.com](https://www.TryExapt.com)
