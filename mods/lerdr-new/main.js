// Lerdr: the + beside the tabs. A terminal, an agent (the ones installed on
// this space's machine, 1 to 9 start them), a space or a worktree. Up and Down
// pick, Enter starts, Esc closes. Herdr's own new menu (Apache-2.0), in
// Lerdr's popup look.

import { View, svg, image } from "gpui-kit";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared } from "herdr";
import { menuClosed } from "./menus.js";
import { sheet, row, rule, section, key, note, keyLabel, empty } from "./sheet.js";

// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function shortcut(name) {
  const k = keys().find((b) => b.section === "global" && b.action === name);
  return keyLabel(k?.keys, window()?.platform === "macos");
}

export default class LerdrNew extends View {
  async close() { menuClosed("lerdr-new"); }

  init(_props, cx) {
    const machine = spaces().find((s) => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      } catch { this.failed = true; }
      cx.notify();
    });
  }

  // Every choice, in order: { id, icon, title, hint, go, off }.
  choices(t) {
    const space = spaces().find((s) => s.active);
    const folder = panes().find((p) => p.focused)?.cwd;
    const installed = this.agents.filter((a) => a.installed);
    const others = this.failed ? [] : this.agents.filter((a) => !a.installed).slice(0, 2);
    const worktree = (action, size) => () => openOverlay({ mod: "worktree", kind: "dialog", ...size, props: { space: space?.id, folder, action } });
    return {
      top: [{ id: "terminal", icon: svg("icons/shell.svg").size(15).text_color(t.foreground), title: "Terminal", hint: shortcut("tab.new"), go: () => run("tab.new", { space: space?.id }) }],
      agents: [...installed, ...others].map((a, i) => ({
        id: `agent-${a.key}`, off: !a.installed, title: a.name,
        icon: a.tint ? svg(a.icon).size(15).text_color(t.foreground) : image(a.icon).w(15).h(15),
        number: a.installed && i < 9 ? String(i + 1) : null, hint: a.installed ? "" : "not installed",
        go: () => run("tab.new", { space: space?.id, argv: a.run }),
      })),
      bottom: [
        { id: "space", icon: svg("mods/lerdr-icons/folder-plus.svg").size(15).text_color(t.muted), title: "New space", hint: shortcut("space.new"), go: () => run("space.new") },
        { id: "worktree", icon: svg("mods/lerdr-icons/git-branch.svg").size(15).text_color(t.muted), title: "New worktree…", off: !space, go: worktree("new", { width: 460, height: 280 }) },
        { id: "worktree-open", icon: svg("mods/lerdr-icons/git-branch.svg").size(15).text_color(t.muted), title: "Open worktree…", off: !space, go: worktree("open", { width: 560, height: 480 }) },
      ],
    };
  }

  start(c) {
    if (!c || c.off) return;
    closeOverlay(props()?.overlay);
    c.go();
  }

  render() {
    const t = theme();
    const { top, agents, bottom } = this.choices(t);
    const picks = [...top, ...agents, ...bottom].filter((c) => !c.off);
    const n = picks.length;
    const sel = picks[Math.min(this.at, n - 1)];
    const draw = (c) => row(t, {
      id: c.id, on: c === sel, icon: c.icon, title: c.title, muted: c.off, compact: true,
      onClick: () => this.start(c),
      onPoint: c.off ? null : (cx) => { const i = picks.indexOf(c); if (i !== this.at) { this.at = i; cx.notify(); } },
      meta: [c.hint ? note(t, c.hint) : null, c.number ? key(t, c.number) : null],
    });
    return sheet(t, "lerdr-new").track_focus(this.handle).py(5).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) return;
        if (e.key === "down" && n) this.at = (this.at + 1) % n;
        else if (e.key === "up" && n) this.at = (this.at + n - 1) % n;
        else if (e.key === "enter") return this.start(sel);
        else if (e.key === "escape") return closeOverlay(props()?.overlay);
        else if (/^[1-9]$/.test(e.key)) return this.start(agents.find((a) => a.number === e.key));
        else return;
        cx.notify();
      })
      .children(top.map(draw))
      .child(section(t, "Start an agent"))
      .children(agents.map(draw))
      .when(!agents.length, (el) => el.child(empty(t, this.failed ? "Could not check installed agents." : "Checking installed agents…")))
      .child(rule(t))
      .children(bottom.map(draw));
  }
}
