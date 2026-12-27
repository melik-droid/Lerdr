// Answering an agent that waits on the person without going to it. Its question
// is read off its screen (`hc read`), and its numbered choices become rows
// (`hc keys`); with no choices, a reply box sends a line (`hc send`). Shared by
// the sidebar and Go to: dev/sync.sh copies this file into the mods that import it.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { hc } from "herdr";
import { askOf } from "./model.js";
import { keyCap } from "./look.js";

// The agent's icon from the app's program table: a one-color glyph or a picture.
export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// The same question, about the same thing: agents ask "Do you want to proceed?" for
// every command, so the words and the choices alone don't tell two apart.
const same = (a, b) => a.question === b.question && a.about === b.about && a.tab === b.tab
  && a.options.length === b.options.length && a.options.every((o, i) => o.label === b.options[i].label);

const HISTORY = "200"; // lines read above the screen, for a prompt taller than it
const UNSEEN = 700; // ms a question that replaced another can't be answered: the click was for the old one

export class Asks {
  constructor(prefix) {
    this.prefix = prefix; // element ids stay unique per mod
    this.asks = new Map(); // address -> { ask, since }: what a waiting agent asks (ask: null while reading)
    this.replies = new Map(); // address -> InputState for a free-text answer
    this.pressed = new Map(); // address -> when it was last answered here
    this.sent = new Map(); // address -> { ask, key, away, agent }: just answered, on its way out
  }

  // null when the screen can't be read: that says nothing about the question.
  async read(address) {
    try {
      const { text, complete } = JSON.parse((await hc(["read", address, "--lines", HISTORY, "--json"])).stdout);
      if (typeof text !== "string") return null;
      const ask = askOf(text, { complete: complete !== false });
      if (ask.options.length || ask.tab) return ask;
      // It looks like a place to type. An agent that waits for a permission has something
      // to pick there, whatever its screen looks like.
      const { status } = JSON.parse((await hc(["get", address, "--json"])).stdout);
      return status?.kind === "permission" ? { ...ask, tab: "menu" } : ask;
    } catch { return null; }
  }

  // `instead`: it takes the place of another question the person was looking at.
  show(a, ask, instead = false) {
    // No choices: a reply box (input state can't be made while drawing).
    if (!ask.options.length && !ask.tab && !this.replies.has(a.address)) {
      const input = InputState.new({ placeholder: "Reply…" });
      input.on("submit", (_e, cx) => { this.reply(a, input.value(), cx); cx.notify(); });
      this.replies.set(a.address, input);
    }
    this.asks.set(a.address, { ask, since: a.since, changed: instead ? Date.now() : 0 });
  }

  // Reads what each newly waiting agent asks, and forgets the ones no longer
  // waiting. One that stopped waiting and waits again asks something new.
  sync(waiting, cx) {
    const live = new Set(waiting.map((a) => a.address));
    for (const map of [this.asks, this.replies]) for (const addr of [...map.keys()]) if (!live.has(addr)) map.delete(addr);
    for (const a of waiting) {
      if (this.asks.has(a.address) && this.asks.get(a.address).since === a.since) continue;
      const entry = { ask: null, since: a.since };
      this.asks.set(a.address, entry);
      // The prompt is drawn a moment after the status changes, or after an answer.
      const now = Date.now(), settled = a.since && now - a.since > 1000 && now - (this.pressed.get(a.address) ?? 0) > 1000;
      cx.timer.after(settled ? 1 : 400, async (cx) => {
        const ask = await this.read(a.address);
        if (this.asks.get(a.address) !== entry) return;
        if (!ask) { entry.unread = true; return; } // refresh tries again
        this.show(a, ask);
        cx.notify();
      });
    }
  }

  // Looks at the shown questions again: one may have been answered elsewhere and
  // followed by another. Two looks have to agree, or a half-drawn screen would show.
  refresh(waiting, cx) {
    for (const a of waiting) {
      const entry = this.asks.get(a.address);
      if (!(entry?.ask || entry?.unread) || entry.looking || entry.answering) continue;
      entry.looking = true;
      cx.spawn(async (cx) => {
        const ask = await this.read(a.address);
        entry.looking = false;
        if (!ask || entry.answering || this.asks.get(a.address) !== entry) return;
        if (!entry.ask) { this.show(a, ask); cx.notify(); return; }
        const seen = entry.next;
        entry.next = same(ask, entry.ask) ? null : ask;
        if (!entry.next || !seen || !same(ask, seen)) return;
        this.show(a, ask, true);
        cx.notify();
      });
    }
  }

  // What to draw for an agent: its question, or the one just answered.
  current(address) {
    return this.sent.get(address) ?? this.asks.get(address);
  }

  // Keeps an answered question for its way out: the other choices fade, then
  // `away` closes it.
  leave(agent, ask, key, cx) {
    const address = agent.address, out = { ask, key, away: false, agent };
    this.pressed.set(address, Date.now());
    this.sent.set(address, out);
    this.asks.delete(address);
    cx.timer.after(130, (cx) => { out.away = true; cx.notify(); });
    cx.timer.after(400, (cx) => { if (this.sent.get(address) === out) this.sent.delete(address); cx.notify(); });
  }

  // Answers, once the screen still shows the question it is for: that may have been
  // answered in its terminal, and something else asked since. When in doubt nothing
  // is typed. `type` is the hc command that does it.
  async send(a, key, type, cx) {
    const entry = this.asks.get(a.address);
    if (!entry?.ask || entry.ask.tab || entry.answering || this.sent.has(a.address) || Date.now() - (entry.changed ?? 0) < UNSEEN) return false;
    entry.answering = true; // before anything is waited for, so a double click answers once
    try {
      const now = await this.read(a.address);
      if (!now || this.asks.get(a.address) !== entry) return false;
      if (!same(now, entry.ask)) { this.show(a, now, true); return false; }
      this.leave(a, entry.ask, key, cx);
      const out = this.sent.get(a.address);
      const r = await hc(type).catch(() => null);
      if (r?.code === 0) return true;
      // It didn't go through: the question is still open.
      if (this.sent.get(a.address) === out) this.sent.delete(a.address);
      if (!this.asks.get(a.address)?.ask) this.asks.set(a.address, entry);
      entry.failed = true;
      return false;
    } finally {
      entry.answering = false;
      cx.notify();
    }
  }

  answer(a, key, cx) {
    cx.spawn((cx) => this.send(a, key, ["keys", a.address, key], cx));
  }

  // `--force`: hc doesn't type into a waiting agent otherwise, which could answer a
  // dialog. The screen was just read, and it shows a place to type (`tab` null).
  reply(a, text, cx) {
    if (!text.trim() || this.asks.get(a.address)?.ask?.options.length) return;
    cx.spawn(async (cx) => {
      if (await this.send(a, null, ["send", "--force", a.address, text], cx)) this.replies.get(a.address)?.set_value("");
    });
  }

  // The question and its choices, without a frame. `roomy`: in Go to's detail,
  // with lines between the choices; else in the sidebar, under the agent's row.
  body(t, a, { roomy = false } = {}) {
    const now = this.current(a.address);
    const ask = now?.ask;
    const id = `${this.prefix}-${a.address}`;
    if (!ask) return div();
    const line = roomy ? t.border : null;
    const choice = (o) => h_flex().id(`${id}-${o.key}`).w_full().min_w(0).gap(8).items_start().rounded(roomy ? 0 : 6).cursor_pointer()
      .px(roomy ? 4 : 4).py(roomy ? 8 : 4).when(Boolean(line), (el) => el.border_b(1).border_color(line))
      .opacity(now.key && now.key !== o.key ? 0 : 1).transition("opacity", { duration: 130, easing: "ease-out" })
      .text_color(now.key === o.key ? t.foreground : roomy ? t.foreground : t.muted)
      .hover((s) => s.bg(t.point).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.answer(a, o.key, cx); })
      .child(keyCap(t, o.key))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(13).child(o.label));
    const input = this.replies.get(a.address);
    // What a choice would allow; for a reply box in the sidebar the question is enough.
    const context = roomy || ask.options.length || ask.tab ? ask.context : [];
    return v_flex().w_full().min_w(0).gap(roomy ? 8 : 4)
      .when(context.length > 0, (el) => el.child(v_flex().w_full().min_w(0).text_size(roomy ? 13 : 12).text_color(t.muted)
        .children(context.map((l) => div().w_full().min_w(0).whitespace_normal().child(l.length > 200 ? `${l.slice(0, 200)}…` : l)))))
      .when(Boolean(ask.question), (el) => el.child(div().w_full().whitespace_normal().text_size(13).text_color(t.foreground)
        .when(roomy, (d) => d.font_semibold()).child(ask.question)))
      .when(ask.options.length > 0, (el) => el.child(v_flex().w_full().ml(roomy ? 0 : -4).children(ask.options.map(choice))))
      .when(Boolean(ask.tab), (el) => el.child(div().text_size(12).text_color(t.dim)
        .child(ask.tab === "long" ? "Too long to show here. Answer it in its tab." : "Answer this one in its tab.")))
      .when(!ask.options.length && !ask.tab && Boolean(input), (el) => el.child(Input.new(input).w_full().h(28).px(8).rounded(6)
        .border_1().border_color(t.input).bg(t.surface).text_size(12.5).text_color(t.foreground)))
      .when(Boolean(now.failed), (el) => el.child(div().text_size(12).text_color(t.blocked).child("Couldn't send that. Try again, or answer in its tab.")));
  }
}
