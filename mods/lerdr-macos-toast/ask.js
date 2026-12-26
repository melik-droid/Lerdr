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

const same = (a, b) => a.question === b.question && a.options.length === b.options.length && a.options.every((o, i) => o.label === b.options[i].label);

export class Asks {
  constructor(prefix) {
    this.prefix = prefix; // element ids stay unique per mod
    this.asks = new Map(); // address -> { ask, since }: what a waiting agent asks (ask: null while reading)
    this.replies = new Map(); // address -> InputState for a free-text answer
    this.pressed = new Map(); // address -> when it was last answered here
    this.sent = new Map(); // address -> { ask, key, away, agent }: just answered, on its way out
  }

  async read(address) {
    const r = await hc(["read", address, "--json"]).catch(() => null);
    try { return askOf(JSON.parse(r?.stdout ?? "{}").text ?? ""); } catch { return askOf(""); }
  }

  show(a, ask) {
    // No choices: a reply box (input state can't be made while drawing).
    if (!ask.options.length && !this.replies.has(a.address)) {
      const input = InputState.new({ placeholder: "Reply…" });
      input.on("submit", (_e, cx) => { this.reply(a, input.value(), cx); cx.notify(); });
      this.replies.set(a.address, input);
    }
    this.asks.set(a.address, { ask, since: a.since });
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
      if (!entry?.ask || entry.looking) continue;
      entry.looking = true;
      cx.spawn(async (cx) => {
        const ask = await this.read(a.address);
        entry.looking = false;
        if (this.asks.get(a.address) !== entry) return;
        const seen = entry.next;
        entry.next = same(ask, entry.ask) ? null : ask;
        if (!entry.next || !seen || !same(ask, seen)) return;
        this.show(a, ask);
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

  // Presses a choice, once the screen still shows the question it answers: it
  // may have been answered in its terminal, and something else asked since.
  answer(a, key, cx) {
    const asked = this.asks.get(a.address)?.ask;
    if (!asked || this.sent.has(a.address)) return;
    cx.spawn(async (cx) => {
      const now = await this.read(a.address);
      if (!same(now, asked)) this.show(a, now);
      else {
        this.leave(a, asked, key, cx);
        hc(["keys", a.address, key]);
      }
      cx.notify();
    });
  }

  reply(a, text, cx) {
    if (!text.trim()) return;
    const ask = this.asks.get(a.address)?.ask ?? askOf("");
    this.leave(a, ask, null, cx);
    this.replies.get(a.address)?.set_value("");
    hc(["send", a.address, text]);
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
    return v_flex().w_full().min_w(0).gap(roomy ? 8 : 4)
      .when(Boolean(ask.question), (el) => el.child(div().w_full().whitespace_normal().text_size(13).text_color(t.foreground)
        .when(roomy, (d) => d.font_semibold()).child(ask.question)))
      .when(ask.options.length > 0, (el) => el.child(v_flex().w_full().ml(roomy ? 0 : -4).children(ask.options.map(choice))))
      .when(!ask.options.length && Boolean(input), (el) => el.child(Input.new(input).w_full().h(28).px(8).rounded(6)
        .border_1().border_color(t.input).bg(t.surface).text_size(12.5).text_color(t.foreground)));
  }
}
