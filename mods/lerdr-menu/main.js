// Lerdr's context menus: a terminal's (the layout's terminal_menu), a tab's and
// a space's (right-click in Lerdr's tab strip and Spaces list). Opened as a
// popup with props { tab: "pane" | "tab" | "space" | "spaces" | "global", target }
// ("spaces": several picked in the sidebar, target { ids }). Up and
// Down move, Enter runs, Esc closes. The items are Herdr's own menu's
// (Apache-2.0), drawn in Lerdr's popup look; a command "worktree" opens the
// worktree dialog instead.

import { View, div, svg } from "gpui-kit";
import { run, props, closeOverlay, openOverlay, theme, keys, window, terminals, spaces, panes, exec, shared, setShared } from "herdr";
import { sheet, row, rule, section, keyLabel, note } from "./sheet.js";
import { groupOf, moveSpace } from "./groups.js";
import { GROUPS, markColor } from "./look.js";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// The other groups (called workspaces on screen) that spaces of one group can
// move to, and a new one.
function moves(ids) {
  const s = shared(GROUPS);
  if (!s?.list?.length) return [];
  return ["Move to workspace", ...s.list.filter((g) => g.id !== groupOf(s, ids[0])).map((g) => [g.name, "group", { ids, group: g.id, color: g.color }]),
    ["New workspace…", "group.new", { ids }]];
}

// [label, command, args], "-" for a line, or any other string for a small heading.
function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab has no pane to split, zoom or close.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      return [
        ...(inTab ? [
          ["Rename", "pane.rename", { pane: tg.pane }],
          "-",
          ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
          ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
          ["Zoom", "pane.zoom", { pane: tg.pane }],
        ] : []),
        ...(term ? ["-", toProgram
          ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
          : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }]] : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? ["-", ["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        "-",
        ["Close tab", "tab.close", { id: tg.id }],
      ];
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? ["-", ["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        "-",
        ...moves([tg.id]),
        "-",
        ["Close space", "space.close", { id: tg.id }],
      ];
    case "spaces":
      return [`${tg.ids.length} spaces`, "-", ...moves(tg.ids)];
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ["Settings", "app.settings", {}],
      ];
  }
}

function icon(command, args) {
  const name = command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus"
    : command === "worktree" ? "git-branch" : command === "app.settings" ? "settings" : command === "pane.split" ? (args?.direction === "down" ? "panel-bottom" : "panel-right")
      : command === "pane.zoom" ? "square" : "terminal";
  return `mods/lerdr-icons/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return keyLabel(k?.keys, window()?.platform === "macos");
}

export default class LerdrMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder) cx.spawn(async (cx) => {
      this.git = await checkout(folder, space.machine).catch(() => null);
      cx.notify();
    });
  }

  choose(it) {
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else if (it[1] === "group") setShared(GROUPS, moveSpace(shared(GROUPS), it[2].ids, it[2].group));
    else if (it[1] === "group.new") openOverlay({ mod: "lerdr-sidebar", kind: "popup", width: 236, height: 260, props: { group: "new", take: it[2].ids } });
    else run(it[1], it[2]);
  }

  render() {
    const t = theme();
    const all = items(props(), this.git);
    const picks = all.filter((it) => typeof it !== "string");
    const n = picks.length;
    return sheet(t, "lerdr-menu").track_focus(this.handle).py(5).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down" && n) this.at = (this.at + 1) % n;
        else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
        else if (e.key === "enter") return this.choose(picks[this.at]);
        else if (e.key === "escape") return closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(all.map((it, i) => {
        if (it === "-") return i > 0 ? rule(t) : null;
        if (typeof it === "string") return section(t, it).px(13).pt(2);
        const k = picks.indexOf(it);
        const danger = it[1].endsWith(".close");
        const hint = shortcut(it[1], it[2]);
        return row(t, {
          id: `mi-${k}`, on: k === this.at, title: it[0], danger, compact: true,
          icon: it[1] === "group" ? div().size(9).rounded_full().bg(markColor(t, it[2].color))
            : svg(icon(it[1], it[2])).size(14).text_color(danger ? t.blocked : t.muted),
          onClick: () => this.choose(it), onPoint: (cx) => { if (this.at !== k) { this.at = k; cx.notify(); } },
          meta: [hint ? note(t, hint) : null],
        });
      }).filter(Boolean));
  }
}
