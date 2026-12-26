// Lerdr's notifications: Herdr's corner note (Herdr's own and every notify())
// drawn as a rounded island, and each one kept in the inbox's Earlier list. A
// note about an agent names it (its title, not "tab 1") and, while it waits on
// the person, says what it asks, read off its screen. Beside the title: the key
// that goes there, or the workspace it is in when that is not the shown one. Click to run its action
// (an agent: go to it); the x only dismisses it.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, checking, spaces, shared, setShared, agents, hc, layoutOptions } from "herdr";
import { inboxAdd, agentName, askOf, noteWhere } from "./model.js";
import { programIcon } from "./ask.js";
import { alpha, picked, pointed, numberKey } from "./sheet.js";
import { GROUPS, look, keyCap, markColor, spaceKey } from "./look.js";
import { groupOf } from "./groups.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

const agentOf = (p) => {
  const terminal = p.action?.name === "agent.focus" ? p.action.args?.terminal : null;
  return terminal ? agents().find((a) => a.address === terminal) ?? null : null;
};

// The key that reaches the agent from here (its tab's in the shown space, its
// space's elsewhere). Those keys count in the shown workspace only, so an agent
// in another one gets that one's name instead.
function place(agent) {
  const t = look(), s = shared(GROUPS), group = s?.list?.find((g) => g.id === groupOf(s, agent.space));
  if (group && group.id !== s.at) {
    return h_flex().flex_none().max_w(110).gap(5).items_center().text_size(12).text_color(t.muted)
      .child(div().size(7).flex_none().rounded_full().bg(markColor(t, group.color))).child(div().min_w(0).truncate().child(group.name));
  }
  const key = numberKey(spaces().find((x) => x.id === agent.space)?.active ? `tab.select:${agent.tab_index}` : spaceKey(agent.space));
  return key ? keyCap(t, key) : null;
}

export default class LerdrToast extends View {
  init(_props, cx) {
    this.over = false;
    this.question = "";
    if (checking()) return;
    const p = props() ?? {};
    const agent = agentOf(p);
    const note = { title: p.title || "Herdr", body: p.body ?? "", level: p.level, action: p.action, who: agent ? agentName(agent) : null, space: agent?.space };
    setShared("merdr.inbox", inboxAdd(shared("merdr.inbox"), note, Date.now()));
    // A waiting agent: what it asks, once its prompt is drawn.
    if (agent?.status === "blocked" && cx && layoutOptions().toast_question !== false) {
      cx.timer.after(300, async (cx) => {
        const r = await hc(["read", agent.address, "--json"]).catch(() => null);
        try { this.question = askOf(JSON.parse(r?.stdout ?? "{}").text ?? "").question ?? ""; } catch {}
        cx.notify();
      });
    }
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const agent = agentOf(p);
    // "Claude Code needs you" over "Refactor auth · portfolio", or over what it asks.
    const where = agent ? [agentName(agent), agent.space_name].filter(Boolean).join(" · ") : noteWhere(p).detail;
    const body = this.question || (agent ? where : p.body);
    const text = (value) => p.fitHeight
      ? div().child(value)
      : div().truncate().child(typeof value === "string" ? value.split("\n", 1)[0] : value);
    const spot = agent ? place(agent) : null;
    const color = t[DOT[p.level] ?? "accent"];
    // As in the inbox: the agent's program in a square, the note's color on its corner.
    const badge = p.icon ? div().size(32).flex_none().flex().items_center().justify_center().child(image(p.icon).w(20).h(20))
      : div().relative().size(32).flex_none()
        .child(div().size(32).rounded(9).bg(pointed(t)).border(1).border_color(t.border).flex().items_center().justify_center()
          .child((agent && programIcon(agent.program, 16, t.foreground)) ?? div().size(9).rounded(5).bg(color)))
        .when(Boolean(agent), (el) => el.child(div().absolute().right(-2).bottom(-2).size(11).rounded(6).bg(color).border(2).border_color(t.popover)));
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (el) => el.w_full().min_h(76).flex_none().py(14))
      .when(!p.fitHeight, (el) => el.size_full())
      .pl(14)
      .pr(10)
      .gap(12)
      .items_center()
      .bg(t.popover)
      .rounded(14)
      .border(1).border_color(t.border)
      .overflow_hidden()
      .cursor_pointer()
      .on_hover((on, cx) => { this.over = on; cx.notify(); })
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(badge)
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(h_flex().min_w(0).gap(8).items_center()
            .child(text(login ? `${login[1]} needs a login: run` : p.title ?? "").min_w(0).font_semibold().text_size(13).text_color(t.foreground))
            .when(Boolean(spot), (el) => el.child(spot)))
          .when(!login && Boolean(body), (el) => el.child(text(body).text_size(12).text_color(t.muted).when(Boolean(this.question), (e) => e.tooltip(where))))
          .when(Boolean(login), (el) => el.child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().tooltip(command).text_size(12).text_color(t.muted).child(command))
            .child(div().id("toast-login-copy").flex_none().px(7).h(22).flex().items_center().rounded(6).bg(pointed(t))
              .text_size(12).text_color(t.foreground).cursor_pointer().hover(s => s.bg(picked(t)))
              .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(command); this.copied = true; cx.notify(); })
              .child(this.copied ? "Copied" : "Copy")))),
      )
      // Clicking anywhere runs the action (an agent: go to it); pointed at, say so.
      .when(this.over && Boolean(p.action?.name), (el) => el.child(div().flex_none().px(8).h(24).flex().items_center().rounded(6)
        .bg(alpha(t.accent, "1f")).text_size(12).font_medium().text_color(t.accent).child(agent ? "Open" : "Go")))
      .child(div().id("toast-close").size(24).flex_none().flex().items_center().justify_center().rounded(6)
        .text_size(15).text_color(t.dim).hover((s) => s.bg(picked(t)).text_color(t.foreground))
        .tooltip("Dismiss")
        .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); })
        .child("×"));
  }
}
