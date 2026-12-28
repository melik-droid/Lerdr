<h1 align="center">Lerdr</h1>

<p align="center">
A calm, Mac-native layout for <a href="https://herdr.dev">Herdr</a>.<br>
One frosted sidebar with your agents in it, one plain surface for your terminals,<br>
and color only where an agent needs you.
</p>

![Lerdr in light mode: the Work workspace in the sidebar with an open question, a working agent and its changes](preview.png)

## Highlights

**See every agent at a glance.** Each space lists its agents, and one circle says how
each is doing:

| Circle | Means |
|---|---|
| filled, with a mark | it needs you |
| turning ring | it is working |
| filled, with a check | it finished, and you haven't looked yet (its name is bold too) |
| empty ring | idle |

**Answer without going there.** A waiting agent shows its question right under its row,
with the command it wants to run. Click a choice, or type a reply. Lerdr reads the agent's
screen again first and sends nothing if the question or the command has changed. What it
can't be sure of, like a choice without numbers or a command taller than the screen, it
leaves to the agent's tab.

**Go anywhere with `⌘P`.** Type a workspace's or a space's name and press Enter to go
there; accents don't matter. Below are agents by state, every other tab, and commands with
their keys, from new tab to settings. Beside the list is the picked one's question, last
lines or spaces. With the search empty, `1` to `9` answer and
`space` peeks at the terminal, ready to type in; `⌘J` closes the
peek, as Esc is the agent's. `⌘K` lists the rest: pin, open in an editor, show
changes, copy the branch, close the tab.

![Go to in dark mode after typing w: the Work workspace first, then the space web, then agents](images/goto.png)

**Clear your inbox with `⌘J`.** What needs you, what finished, and earlier
notifications: one row per agent, sorted by workspace and space. Click a workspace
or a space at the top, or press `⇥`, to see only that one. Answer one and the next is already picked.

![The inbox in light mode: what waits, what finished and earlier notes under the workspaces Work and Home](images/inbox.png)

**Two sidebars.** The Display button beside *Spaces* switches between **Nested** (agents
under their space) and **Separate** (spaces above, agents below, by priority or by
space). It hides idle agents and branch names too.

![The Separate view in dark mode, with the Changes panel open](images/separate.png)

**Keep work and home apart.** Put spaces in workspaces and see one workspace at a time.
*New workspace* at the bottom of the sidebar makes the first one, `+` the next. Switch in
that row, by swiping sideways with two fingers over the sidebar, or with `⌘⌥←` and
`⌘⌥→`; in the row, a workspace where an agent needs you is marked.
To move spaces, `⌘`-click the ones you want and right-click, then pick a workspace.
Right-click a workspace to rename, recolor or delete it. Go to, the inbox and the agent
switcher still reach all of them.

### And also

- `Changes +22 −3` in the top row: what the folder in front has changed since its last
  commit, new files included.
- Claude's five-hour and weekly limits under the terminals, and Codex's and Antigravity's
  if you like ([how](#plan-limits)).
- Switch agents with `ctrl-tab`, most recent first.
- Reopen a closed tab. A Claude Code tab comes back in its own conversation.
- Browse and resume this space's past Claude Code sessions.
- Floating notes, a folder opener for your editors, macOS notifications, a Dock badge,
  focus that follows the mouse.
- Light and dark, following the system. Text keeps at least 4.5:1 contrast on the
  theme's own grounds.

## Install

You need macOS and Herdr 0.1.19 or newer. Built and tried on 0.1.21.

```sh
git clone https://github.com/melik-droid/Lerdr
sh Lerdr/install.sh
```

Or ask your agent in Herdr: *Add this Herdr layout: https://github.com/melik-droid/Lerdr*

The installer copies the layout, its mods and two themes into `~/.config/herdr-app`,
adds the keys below, checks the mods and switches to Lerdr. It never overwrites a
file it did not install. `keys.json` is backed up first, and a key you already use in
Lerdr's section stays yours. `⌘⇧L` takes you back to your other layouts.

| Option | Effect |
|---|---|
| `--no-switch` | install, but keep the layout that is showing |
| `--no-check` | skip the version check and `herdr-app check` |
| `--home DIR` | install into another Herdr home |

**Updates** come by themselves. Once a day, while you are in another app, Lerdr looks for
a new version here on GitHub, tries it in a folder of its own, and installs it if it
passes. Terminals keep running. If you changed Lerdr's files, it leaves them alone and
tells you there is a new version. **Settings › Look › Lerdr updates** has *Tell me first*
and *Off* too.<br>
**By hand**, or once if your Lerdr is from before 1.0: `git -C Lerdr pull && sh Lerdr/install.sh`.
This replaces Lerdr's own files, with any edits you made to them.<br>
**Uninstall:** `sh Lerdr/uninstall.sh`. It removes only what the installer added.

## Keys

| Key | Does |
|---|---|
| `⌘P` | Go to |
| `⌘J` | Inbox; while you peek at a terminal, close the peek |
| `⌘B` | hide or show the sidebar |
| `⌃1` to `⌃9` | the space at that place in the workspace shown |
| `⌘1` to `⌘9` | the tab at that place, as in Herdr |
| `⌘⌥←` `⌘⌥→` | previous or next workspace; with fewer than two, the split beside, as in Herdr |
| `⌃⇥` | switch agent: hold `⌃`, tap `⇥`, let go |
| `⌘⇧O` | open the focused pane's folder in an editor |
| `⌘⇧T` | reopen the last closed tab |
| `⌘⇧H` | past Claude Code sessions |
| `⌘⇧N` | notes |

## Make it yours

**Settings › Look** has a switch for most things: how much shows through the glass,
whether the sidebar slides away or folds to a rail, color dots or letters for spaces,
which buttons the top row has, whether tabs and spaces show their `⌘1` and `⌃1`, what the
inbox and the Dock badge count, and the alert sound.

**Alert sound.** When an agent finishes or needs you, Lerdr plays short, low wooden notes.
Set *Alert sound* to *Herdr's* for the original. Herdr keeps one sound for all layouts, so
your choice plays in the others too. A sound you set yourself in `settings.json` stays.

To change colors, copy `themes/lerdr-light.json` or `lerdr-dark.json` under a new name
and edit the copy, so an update doesn't undo it.

**A button for your own mod.** Declare one in its `mod.json` and Lerdr puts it in the
top row, as a side panel or a tab:

```json
{ "button": { "label": "Board", "opens": "panel", "order": 1 } }
```

**A thin cursor.** Herdr draws the cursor your shell asks for, and a block when it asks
for none. For a bar, in zsh, add this to `~/.zshrc`:

```sh
if [[ -n $HC_TERMINAL_ID ]]; then
  _bar_cursor() { printf '\e[5 q' }
  precmd_functions+=(_bar_cursor)
fi
```

This asks for a blinking bar. Herdr 0.1.21 draws it steady; blinking is
[proposed](https://github.com/herdrdev/herdr-app/pull/1956). Claude Code keeps the bar
when it uses the terminal's own cursor (`CLAUDE_CODE_NATIVE_CURSOR=1` if it draws a
block instead).

### Plan limits

**Claude** needs one line of setup. Claude Code tells its status line how much of your plan is used. Pass that on to
Lerdr's small script, after your status line command reads its input:

```sh
input=$(cat)
printf '%s' "$input" | sh ~/.config/herdr-app/mods/lerdr-status/claude-usage.sh
```

**Codex** and **Antigravity** have a switch each in **Settings › Look**, both off at first.
They need no setup beyond being signed in. While one is on, Lerdr runs `codex app-server`
or `agy usage` for a few seconds, every ten minutes and when an agent of that kind
finishes. Neither uses up any of your plan.

The numbers turn yellow at 70% and red at 90%. Click them for reset times. A window that
has ended shows 0% until you use that agent again.

## What it runs

Lerdr's only network request of its own is the daily look for a new version, with `curl`,
to this repo on GitHub. On your computer, its mods run:

- `git`, for branches and changed lines. It never writes to your repos.
- `hc`, Herdr's own tool, to read what a waiting agent asks, send your answer and list
  your machines.
- `sh`, `open` and `osascript`, to find and open editors, find Claude Code sessions
  under `~/.claude` and post macOS notifications.
- `codex` and `agy`, only if you turn their limits on. They ask their own servers.

On a remote space, `git` runs on that machine. [RECIPE.md](RECIPE.md) has the details,
and enough to rebuild the layout from scratch.

## Coming from Merdr

Lerdr is the redesign of [Merdr](https://github.com/melik-droid/Merdr). They install
side by side and share space colors, pins, notes and the inbox, so you can switch back
and forth. If your status line calls Merdr's `claude-usage.sh`, change it to the path
above before you uninstall Merdr.

## License

MIT. Several mods started as Herdr's own (Apache-2.0). Lerdr is not affiliated with
Herdr.
