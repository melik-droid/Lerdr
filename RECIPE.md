# Lerdr

A Herdr window that looks like a native Mac app: one frosted sidebar from top to
bottom with every space and its agents, and one plain, solid surface for tabs and
terminals. No islands, no borders around regions, only hairlines. Color marks an
agent's state and nothing else.

![Lerdr](preview.png)

## What you see

Left to right:

- **Sidebar, 256px**, translucent over the window's blur (`canvas`: `#eef0f3cc` light,
  `#202226d9` dark). At the top 48px with the macOS window buttons
  (`traffic_lights: [18, 17]`) and a hide button on the right. Then **Go to** and
  **Inbox** (28px rows, with their keys and the inbox's count), a **Spaces** heading
  with a Display and a + button, and the list. Rows are inset 10px with 7px corners.
  - Space row, 28px: 7px color dot (or a 14px lettered square), name, branch, ahead
    and behind, and its key (`⌃1`) in a small box at the right, like Go to's; the selected row has none. Agent row, 28px: 14px state circle, name, time since its state changed.
    Helper row, 26px, with tree lines. A question sits under its agent's row.
  - Along the bottom, 40px: the groups of spaces, called workspaces on screen,
    centered. The shown one is a 26px pill with an
    8px color dot and its name, the others are dots, then a + button. Without groups,
    a quiet "+ New workspace" button in the middle.
- **Work column**, solid `surface` (`#ffffff` light, `#0d0d0e` dark), with 1px `border`
  lines (`#e6e7ea` / `#232427`) between its parts:
  - **Top row, 48px**: 28px tabs, each ending in its key (`⌘1`) in the same box (the shown tab has its x there), and +. A split
    with several agents has an icon for each (three, then `+1`), all but one at 45%: the one the tab
    goes by, last used there. A name given to the tab goes before theirs. Beside the tabs: Changes with its line counts, Files, other
    mods' buttons, editor, sessions, notes, Settings. With the sidebar hidden, it also
    has the sidebar button, the space's name and the inbox.
  - **Terminals**, split by a 1px line. Each pane has a 34px header: program icon,
    title, folder and branch, state, and four buttons. Unfocused panes fade
    (`veil` 0.4). There is no focus ring.
  - **Side panel, 368px**, hidden at first: Herdr's own Files or Changes.
  - **Strip, 30px**: machine, branch, background jobs, plan limits, commands key.

Type: Menlo in terminals, the system font elsewhere, 13px in lists and 12px for
secondary text.

| | light | dark |
|---|---|---|
| text / muted / dim | `#1b1c1f` / `#56585f` / `#696c74` | `#e8e9ec` / `#a9abb2` / `#8b8e96` |
| needs you / working / done | `#b4401c` / `#8a5a00` / `#25703f` | `#ff9166` / `#dba94c` / `#6fbf86` |
| accent | `#2563d9` | `#6a9cff` |
| selection / hover (over any ground) | black 8% / 5% | white 10% / 5% |

## How it behaves

- **States**: blocked is a filled circle with a mark, working a ring that turns every
  1.4s, done a filled circle with a check, idle an empty ring. Resting states cross-fade
  in 160ms. A done agent you haven't looked at has a bold name. When an agent finishes out of
  sight, its row lights up in the done color once and fades in a second.
- **Selection** springs to its row or tab (response 220ms, damping 0.9; in Go to, the inbox
  and the switcher 180ms, 0.95, and in place after a search). Hover fades in
  120ms. New rows open to their height in 220ms and slide in 16px.
- **Questions**: read off the agent's screen (`hc read`). What it is about (the
  command to run) stands above it, up to 6 lines. Clicking a choice reads the screen again
  and presses the key only if the whole prompt is the same, not just its question; one
  press at a time, and none for 700ms after another question took its place. The other
  choices fade (130ms), then the block closes; if the key didn't go through, it comes back. Without numbered choices there is a
  reply box, but only at an empty prompt or in an input box, and not when `hc get` says
  `kind: "permission"`: Enter would pick what a menu has marked. A menu without numbers,
  or a prompt that starts above the screen, says to answer in its tab. An edit shows its
  changed lines first.
- **Groups**: the first one takes every space, a later one starts empty and is shown. The
  list, the heading and the agents are the shown group's; pinned agents stay. Clicking a
  group, `cmd-alt-left` and `cmd-alt-right`, or two fingers sideways over the sidebar (one
  group per swipe) goes to its last space; the keys and the swipe stop at the first and the last group. The groups' pages stand
  side by side on one strip that springs to the shown one (response 300ms, damping 1), so
  the old page leaves as the new one comes; the names below open and close in 240ms. A new
  space joins the group shown, and the sidebar follows the shown space into its group. A
  group out of sight has the "needs you" mark when an agent there waits. Right-click a
  group for its name, color and Delete (its spaces go to the first group), a space for
  Move to workspace. With groups, `cmd`-click picks spaces (accent at 20% over the row) and
  the menu moves them together, to a group or a new one; a plain click lets go of them.
- **Display menu**: Nested or Separate, sort (Separate only), idle agents, branch names.
- **`cmd-b`** slides the sidebar out in 260ms. It keeps its full width and leaves under
  the window's edge. With the option on Rail it stops at the window buttons' width. The
  side panel slides in 220ms. A second press turns either round where it is.
- **Go to** (`cmd-p`), 760px: a 320px list and a detail. Up, Down, Enter; `ctrl-d`
  closes the tab; `cmd-k` opens the actions; Esc closes the actions first, then the
  panel. A workspace or a space the search names comes first, commands last. With the
  search empty, `1` to `9` answer and `space` peeks. It comes down
  8px and fades in (140ms); typing works from the start.
- **Peek**: a terminal over the tab, 80% of the window, with the keyboard from the
  start, Esc included. A 40px bar on top: Open, and Close with `cmd-j`,
  the inbox's key (macOS keeps `cmd-escape` for itself).
- **Inbox** (`cmd-j`): the same panel over what waits, what finished and earlier notes,
  one 48px row per agent: state circle (dim once read), name and time, and under it the
  space and what happened. Headings are the workspaces, the only colored dots; narrowed
  to one, they are its spaces. A 38px row of filters (all, each workspace, the picked
  one's spaces) steps with Tab.
- **Alert sound**: `wood-done.mp3` rises (G3, D4), `wood-blocked.mp3` knocks twice and falls
  (D4, D4, A3); no echo, about half a second. `lerdr-bar` writes the choice (`sounds.js`) to
  `sounds` in `settings.json`, once at start and when it changes.
- **Notes** slide in 10px over the strip, 16px from the side, newer ones on top, for 6
  seconds, longer while pointed at.
- **Plan limits** (`limits.js`): Claude's from its status line, Codex's and Antigravity's
  (options, off) from their own commands. The strip shows an agent's windows with small
  meters, without them when it is narrow; for Antigravity the group closest to a limit. A
  click opens all of them 8px over the strip, a second one closes them. An ended window reads 0%, and the newest word on each window is
  kept, since idle Claude sessions go on writing old ones.
- **Changes count**: read when the folder changes, a turn or command ends, or the
  window comes to the front, and once a minute, at most every 5 seconds.
- **Focus follows the pointer** into another pane after 100ms.

## Built from

- `layouts/lerdr.json`: root row (`titlebar: none`, `window_blur`, `terminal_opacity` 0)
  of `sidebar` (`sidebar-head`, `sidebar-list`) and `work` (`bar`; `work-body` with
  `main` and the hidden `panel`, whose `panel-body` stack holds the shipped `files` and
  `changes`; `status`). `main` has background `border` and a pane gap of 1: that gap is
  the split line.
- `lerdr-sidebar`: props `{ head }`, none (the list), `{ display }`, `{ add }` and
  `{ group }` (its menus). Rows come from `spaceRows`, `pinnedRows` and `agentRows` in `model.js` as one
  flat list. `refs.js` tracks git and machines, from Herdr's `spaces`.
- `lerdr-bar`: tabs, buttons, both slides, the panel remembered per space, the Dock
  badge and the agent order. Commands `sidebar`, `inbox` (closes a peek first), `changes`, `next-group`,
  `prev-group` and `space-1` to `space-9` (the nth space of the group shown).
- `lerdr-goto` and `lerdr-inbox`: the inbox subclasses Go to (a copy, `goto.js`).
- `lerdr-status`, `lerdr-pane-header`, `lerdr-menu`, `lerdr-new`, `lerdr-open`,
  `lerdr-sessions`, `lerdr-notes`, `lerdr-switcher`, `lerdr-peek`, `lerdr-macos-toast`: the rest.
- `lerdr-dim`: the dark (35% black) behind Go to, the inbox, Open folder in and Claude
  sessions. It comes in 180ms and goes in 140ms; the panel itself drops 10px in 180ms.
  One such panel is open at a time.
  `lerdr-icons` only holds pictures.
- Copied into each mod that uses them: `model.js` (pure logic), `look.js` (marks and
  buttons), `ask.js` (questions), `sheet.js` (popups), `menus.js` (a popup's button closes
  it again), `git.js` (changed lines), `groups.js` (groups of spaces).
- Shared state: `lerdr.view`, `lerdr.groups`, and Merdr's `merdr.inbox`, `merdr.recentAgents`,
  `merdr.closed`, `merdr.claude.sessions`, `merdr.sidebar.slide`, `merdr.pane.rects`,
  `merdr.notes.overlay`, `merdr.editor.last`. Files: `data/merdr/`.
- Programs: `git` (branches; `--no-optional-locks` for changed lines), `hc` (`read`,
  `keys`, `send`, `get`, `machine`), `sh` (finds editors, sessions under `~/.claude` and
  mods' `mod.json`), `open`, `osascript`, and `~/Applications/Herdr Notify.app` if you
  have it. Only the updater uses the network itself: `curl`, to this repo on GitHub.
  `codex app-server` and `agy usage --json` run only with their option on.
- Updates: `lerdr-bar` runs `update.sh` once a day (`update.js` says when; option `updates`:
  `auto`, `tell`, `off`; command `update`). It compares `VERSION` with the one `install.sh`
  wrote into `layouts/.lerdr-owned-lerdr`, checks that file's checksums for edits by the
  person, installs the new package into a temporary home with `herdr-app check`, and only
  then runs its installer on the real one, on its own, since that restarts `lerdr-bar`.

## Watch out

- Never keep a `cx`. An animation that kept a click's `cx` froze half way.
- Herdr handles Esc itself. To close something inside a popup first, take the
  `overlay.close` action on the popup's root while it is open.
- Herdr draws a popup's frame at once, so a popup that moves in needs `"frame": "none"` in
  its `mod.json` and draws its own. A notification's frame can't be dropped, nor its
  place changed: the copy Herdr opens hands the note to an `openOverlay` window with
  `"frame": "none"` and closes itself.
- Overlays stacked as popups close together, so the actions menu is drawn inside Go to.
- `colors.background` has to end in `00`, or it hides the glass.
- `window_blur` only blurs what is behind the window.
- Sizes from `on_size_change` are screen px: divide by `settings().zoom`.
- A layout can't set its own options from a mod, so the sidebar's view is shared state.
- The split line is 1px, so it is a thin target for the mouse.

## Done when

- `herdr-app check` passes for every mod with a `main.js`, and `herdr-app status` shows
  no errors.
- Clicking Changes twice opens and closes the panel, again and again.
- `cmd-b` hides the sidebar, and the top row then clears the window buttons.
- A waiting agent's question shows in the sidebar, and `1` in Go to answers it.
- `cmd-k` then Esc leaves Go to open.
- Both appearances read well, with one pane and with a split.
