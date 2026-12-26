// Lerdr: the bar over a terminal you peek at. The terminal has the keyboard from
// the start, Esc included (agents use it); the inbox's key, cmd-j,
// closes (lerdr-bar).
// Opened by peekAt() in look.js.
// Props: { terminal, title, overlay }.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, terminals, panes, spaces, run, props, closeOverlay } from "herdr";
import { look, statusMark, keyCap, stop } from "./look.js";
import { shortcut } from "./sheet.js";
import { agentName } from "./model.js";

export default class LerdrPeek extends View {
  close() { closeOverlay(props()?.overlay); }

  // Its pane; without one (a sub-agent's terminal), a tab of its own in the
  // shown space, or in one on its machine when that is another.
  go() {
    const terminal = props()?.terminal;
    if (panes().some((p) => p.terminal === terminal)) run("pane.focus", { terminal });
    else {
      const machine = terminal?.includes("/") ? terminal.split("/")[0] : null;
      const there = spaces().filter((s) => (s.machine ?? null) === machine), space = there.find((s) => s.active) ?? there[0];
      if (!space) return;
      if (!space.active) run("space.select", { id: space.id });
      run("terminal.keep", { terminal });
    }
    this.close();
  }

  render() {
    const t = look(), { terminal, title } = props() ?? {};
    const a = agents().find((x) => x.address === terminal), k = terminals().find((x) => x.address === terminal);
    const hint = (id, label, key, onClick) => h_flex().id(id).flex_none().h(26).px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.point).text_color(t.foreground)).on_click(onClick).child(label).when(Boolean(key), (el) => el.child(keyCap(t, key)));
    return h_flex().id("lerdr-peek").on_mouse_down("left", stop) // the terminal keeps the keyboard
      .size_full().pl(14).pr(8).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border).text_size(12.5)
      .when(Boolean(a ?? k?.status), (el) => el.child(statusMark(t, a?.status ?? k.status, "peek-mark")))
      .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(title || (a ? agentName(a) : k?.name || k?.template || k?.program?.name || terminal || "")))
      .when(Boolean(a?.space_name), (el) => el.child(div().flex_none().text_color(t.dim).child(a.space_name)))
      .child(div().flex_1())
      .child(hint("peek-go", panes().some((p) => p.terminal === terminal) ? "Open" : "Keep as a tab", "", () => this.go()))
      .child(hint("peek-close", "Close", shortcut("lerdr-bar.inbox") || "⌘W", () => this.close()));
  }
}
