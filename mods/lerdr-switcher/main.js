// Lerdr: switch between agents the way you switch apps. ctrl-tab lists every
// agent, on every space, by when you last looked at it (lerdr-bar keeps that
// order in shared "merdr.recentAgents"), each with its status, and starts on the
// one before this one. Hold ctrl and tap tab (shift-tab goes back); let go and
// you're there. Enter and a click do the same; Esc closes it. After Over9k's
// Switcher (herunan/herdr-over9k, MIT).

import { View, div, svg } from "gpui-kit";
import { ScrollHandle } from "gpui-base";
import { sheet, row, empty, keysLine, list as list_, picked, ROW2 } from "./sheet.js";
import { look, statusMark } from "./look.js";
import { agents, run, props, closeOverlay, shared, nextCommand } from "herdr";
import { switcherOrder, agentName } from "./model.js";
import { programIcon } from "./ask.js";

export default class LerdrSwitcher extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.handle.focus();
    this.items = switcherOrder(agents(), shared("merdr.recentAgents"));
    // The one before this one: the first that isn't being looked at.
    const here = this.items.findIndex((a) => a.focused);
    this.at = this.items.length > 1 ? (here === 0 ? 1 : 0) : 0;
    this.done = false;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.handle.focus();
        else if (c === "next" || c === "prev") { this.move(c === "next" ? 1 : -1); cx.notify(); }
      }
    });
  }

  move(by) {
    const n = this.items.length;
    if (n) this.at = (this.at + by + n) % n;
    this.scroll?.scroll_to_item(this.at + 1); // the selection is the first child
  }

  go() {
    if (this.done) return;
    this.done = true;
    const a = this.items[this.at];
    closeOverlay(props()?.overlay);
    if (a && !a.focused) run("agent.focus", { terminal: a.address });
  }

  render() {
    const t = look();
    const state = { blocked: "needs you", working: "working", done: "finished" };
    const status = (a) => statusMark(t, a.status, `sw-${a.address}`);
    const item = (a, i) => row(t, {
      id: `sw-${a.address}`, bold: i === this.at,
      icon: programIcon(a.program, 16, t.foreground) ?? svg("icons/shell.svg").size(16).text_color(t.foreground),
      title: agentName(a),
      sub: [a.space_name, a.focused ? "here" : state[a.status]].filter(Boolean).join(" · "),
      onClick: () => { this.at = i; this.go(); },
      meta: [status(a)],
    });
    return sheet(t, "lerdr-switcher").track_focus(this.handle)
      // Letting go of ctrl (or cmd, for a remapped cmd-tab) goes.
      .on_modifiers_changed((e) => { if (!e.modifiers.control && !e.modifiers.platform) this.go(); })
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (e.key === "enter") this.go();
        else if (e.key === "escape") { this.done = true; closeOverlay(props()?.overlay); }
        else if (e.key === "down" || (e.key === "tab" && !m.shift)) this.move(1);
        else if (e.key === "up" || (e.key === "tab" && m.shift)) this.move(-1);
        else return;
        cx.notify();
      })
      .when(!this.items.length, (el) => el.child(empty(t, "No agents running.", "Start one from the + next to the tabs.")))
      .when(this.items.length > 0, (el) => el.child(list_("switcher-list", this.items.length * ROW2, 8 * ROW2, this.scroll).relative()
        .child(div().id("sw-pick").absolute().left(6).right(6).h(ROW2).rounded(8).bg(picked(t))
          .top(6 + this.at * ROW2).spring("top", { response: 180, damping: 0.95 }))
        .children(this.items.map(item))))
      .child(keysLine(t, [["⌃ ⇥", "Next"], ["⇧ ⇥", "Back"]], "let go of ⌃ to switch"));
  }
}
