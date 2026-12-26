// lerdr: go to an agent or a tab (cmd-p), and answer an agent from there. A
// search over two columns: what there is on the left, what the picked one is
// doing or asking on the right. Up and Down pick, Enter goes; with the search
// empty, 1 to 9 answer and Space peeks; cmd-k lists what else can be done.
// The inbox (lerdr-inbox) is the same panel over what wants the person.
// After Herdr's own picker (Apache-2.0).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, ScrollHandle } from "gpui-base";
import { agents, spaces, panes, home, run, hc, props, closeOverlay, openOverlay, setShared, shared, terminals, checking } from "herdr";
import { agentLabel, paneTitle, shortFolder, gotoRows, inboxRows, inboxRemove, noteWhere, isGone, tailOf, ago } from "./model.js";
import { Asks, programIcon } from "./ask.js";
import { look, icon, statusMark, spaceMark, diffMark, keyCap, duration } from "./look.js";
import { sheet, searchLine, section, empty, rule } from "./sheet.js";
import { readDiff } from "./git.js";

const MID = 436; // both columns' height
const LIST = 320;
const ROW = 34, HEAD = 32;
const SHELLS = new Set(["zsh", "bash", "fish", "sh", "nu", "pwsh", "dash", "ksh", "tcsh"]);
const LEVEL = { error: "blocked", warning: "working", success: "done", info: "accent" };

export default class Goto extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.asks = new Asks("goto-ask");
    this.filter = "";
    this.sel = null; // the picked row's key; null: not picked yet
    this.at = 0; // and its place, for when that row goes
    this.menu = null; // the actions' picked line while they show
    this.detail = null; // { key, text, diff }: what the right column has read
    this.shown = true; // false for a frame when the detail changes, so it fades in
    this.machines = [];
    this.input = InputState.new({ placeholder: this.inbox ? "Search the inbox" : "Go to an agent, tab or space" });
    this.input.on("change", (_e, cx) => {
      const value = this.input.value();
      if (value === this.filter) return;
      this.filter = value;
      this.sel = null;
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => (this.menu === null ? this.open(this.picked()) : this.act(this.actions(this.picked())[this.menu], cx)));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) return;
    // The picked one's last lines, kept current while the panel is open.
    cx.timer.every(2000, (cx) => { if (this.detail) this.read(this.detail.key, cx, true); this.asks.refresh(agents().filter((a) => a.status === "blocked"), cx); });
    if (!this.inbox) cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => m.state === "connected" && !m.temporary).map((m) => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  // ---- what there is ----

  rows() {
    const all = agents(), sp = spaces(), ps = panes();
    const tabs = new Map(sp.flatMap((w) => w.tabs.map((tab) => [tab.id, { tab, w }])));
    const per = {};
    for (const a of all) per[a.tab] = (per[a.tab] ?? 0) + 1;
    this.label = (a) => agentLabel(a, tabs.get(a.tab)?.tab, per[a.tab] > 1);
    if (this.inbox) {
      const f = this.filter.trim().toLowerCase(), has = (...words) => !f || words.filter(Boolean).join(" ").toLowerCase().includes(f);
      // One just answered stays a moment, so its question can leave.
      const list = all.map((a) => (this.asks.sent.has(a.address) ? { ...a, status: "blocked", since: this.asks.sent.get(a.address).agent.since } : a))
        .filter((a) => has(a.space_name, this.label(a), a.program?.name));
      const notes = (shared("merdr.inbox") ?? []).filter((e) => has(e.title, e.body, e.who));
      return inboxRows(list, notes).map((r) => (r.agent ? { ...r, key: `agent-${r.agent.address}`, ...tabs.get(r.agent.tab) } : r.note ? { ...r, key: `note-${r.note.id}` } : r));
    }
    // A tab without an agent: the name it was given, else its folder, else what runs in it.
    const tabName = (tab) => {
      const pane = ps.find((p) => p.tab === tab.id && p.focused) ?? ps.find((p) => p.tab === tab.id);
      return tab.named ? tab.name : SHELLS.has(pane?.program?.name) ? shortFolder(pane?.cwd, home()) || pane.program.name
        : paneTitle(pane, home()) || shortFolder(pane?.cwd, home()) || `Tab ${tab.name}`;
    };
    const out = gotoRows({ spaces: sp, agents: all, labelOf: this.label, tabName, filter: this.filter });
    const fresh = [{ key: "new-tab", make: "New tab", go: () => run("tab.new") }, { key: "new-space", make: "New space", go: () => run("space.new") },
      ...this.machines.map((m) => ({ key: `new-${m}`, make: `New space on ${m}`, go: () => run("space.new", { machine: m }) }))]
      .filter((r) => r.make.toLowerCase().includes(this.filter.trim().toLowerCase()));
    return fresh.length ? [...out, { head: "New" }, ...fresh] : out;
  }

  // The picked row. When it goes, the one that takes its place is picked: in the
  // inbox, after an answer, that is the next agent that waits.
  pick(rows) {
    const picks = rows.filter((r) => r.key);
    let i = this.sel === null ? -1 : picks.findIndex((r) => r.key === this.sel);
    if (i < 0 && this.sel === null && !this.filter && !this.inbox && picks[0]?.agent?.status !== "blocked") i = picks.findIndex((r) => r.w?.active && r.tab?.active);
    if (i < 0) i = Math.max(0, Math.min(this.at, picks.length - 1));
    this.at = i;
    this.sel = picks[i]?.key ?? null;
    return { picks, now: picks[i] ?? null };
  }

  picked() {
    return this.pick(this.rows()).now;
  }

  where(r) {
    const ps = panes();
    const pane = r?.agent ? ps.find((p) => p.pane === r.agent.pane) : ps.find((p) => p.tab === r?.tab?.id && p.focused) ?? ps.find((p) => p.tab === r?.tab?.id);
    return { pane, folder: pane?.cwd || r?.w?.folder || null, machine: r?.w?.machine ?? null, branch: pane?.branch ?? r?.w?.branch ?? null, terminal: r?.agent?.address ?? pane?.terminal ?? null };
  }

  // ---- the right column ----

  // The old detail stays while the next is read, and moving quickly through the
  // list reads nothing on the way.
  want(key, cx) {
    if (this.wanted === key) return;
    this.wanted = key;
    cx.timer.after(this.detail ? 120 : 1, (cx) => { if (this.wanted === key) this.read(key, cx); });
  }

  read(key, cx, again = false) {
    if (this.reading) { if (!again) cx.timer.after(60, (cx) => { if (this.wanted === key) this.read(key, cx); }); return; }
    const r = this.rows().find((x) => x.key === key);
    if (!r) return;
    const { folder, machine, terminal } = this.where(r);
    this.reading = true;
    cx.spawn(async (cx) => {
      const [text, diff] = await Promise.all([
        terminal ? hc(["read", terminal, "--json"]).then((x) => JSON.parse(x.stdout).text).catch(() => null) : null,
        again ? this.detail?.diff ?? null : r.agent || r.tab ? readDiff(folder, machine) : null,
      ]);
      this.reading = false;
      if (this.wanted !== key) return;
      const fresh = this.detail?.key !== key;
      if (!fresh && this.detail.text === text) return;
      this.detail = { key, text, diff };
      if (fresh) { this.shown = false; cx.timer.after(16, (cx) => { this.shown = true; cx.notify(); }); }
      cx.notify();
    });
  }

  // ---- what can be done ----

  open(r) {
    if (!r) return;
    if (r.note && (!r.note.action?.name || isGone(r.note, terminals()))) return;
    this.close();
    if (r.agent) run("pane.focus", { pane: r.agent.pane });
    else if (r.tab) run("tab.select", { id: r.tab.id });
    else if (r.note) run(r.note.action.name, r.note.action.args ?? {});
    else r.go?.();
  }

  // { label, key (drawn), press (typed), run }, "-" for a line.
  actions(r) {
    if (!r) return [];
    if (r.note) return [
      ...(r.note.action?.name && !isGone(r.note, terminals()) ? [{ label: "Open", key: "↵", run: () => this.open(r) }] : []),
      { label: "Remove from the inbox", key: "R", press: "r", stay: true, run: () => setShared("merdr.inbox", inboxRemove(shared("merdr.inbox"), r.note.id)) }];
    if (!r.tab) return [{ label: r.make, key: "↵", run: () => this.open(r) }];
    const { folder, machine, branch, terminal } = this.where(r);
    return [
      { label: "Open", key: "↵", run: () => this.open(r) },
      ...(terminal ? [{ label: "Peek without leaving", key: "Space", press: "space", run: () => this.peek(r) }] : []),
      ...(r.agent ? [{ label: r.agent.pinned ? "Unpin" : "Pin to the top", key: "P", press: "p", stay: true, run: () => run("terminal.pin", { terminal: r.agent.address, pinned: !r.agent.pinned }) }] : []),
      ...(folder ? [{ label: "Open in editor…", key: "E", press: "e", line: true, run: () => { this.close();
        openOverlay({ mod: "lerdr-open", kind: "popup", at: "top", offset: 96, width: 400, height: 0.8, props: { folder, machine } }); } }] : []),
      { label: "Show changes", key: "D", press: "d", line: !folder, run: () => { this.open(r); run("lerdr-bar.changes"); } },
      ...(branch ? [{ label: this.copied ? "Copied" : "Copy branch name", key: "B", press: "b", stay: true, run: (cx) => { cx.write_to_clipboard(branch); this.copied = true; } }] : []),
      { label: "Close tab", key: "⌃D", line: true, danger: true, run: () => this.closeTab(r) },
    ];
  }

  // Runs one. What leaves the panel open shows its effect for a moment, then the
  // actions close.
  act(action, cx) {
    if (!action) return;
    action.run(cx);
    if (action.stay) cx.timer.after(350, (cx) => { this.menu = null; this.copied = false; cx.notify(); });
    cx.notify();
  }

  toggleActions(cx) {
    this.menu = this.menu === null && this.picked() ? 0 : null;
    cx.notify();
  }

  peek(r) {
    const { terminal } = this.where(r);
    if (!terminal) return;
    this.close();
    run("terminal.peek", { terminal });
  }

  closeTab(r) {
    if (!r?.tab) return;
    this.close();
    run("tab.close", { id: r.tab.id });
  }

  // The panel sees each key before the search field does; what it takes is not typed.
  key(e, cx) {
    const m = e.modifiers ?? {}, r = this.picked(), plain = !m.platform && !m.control && !m.alt;
    const taken = () => { cx.stop_propagation(); cx.notify(); };
    if (e.key === "k" && m.platform) { this.toggleActions(cx); return taken(); }
    if (e.key === "d" && m.control) { this.closeTab(r); return taken(); }
    if (this.menu !== null) {
      const list = this.actions(r), n = Math.max(1, list.length);
      if (e.key === "enter" || e.key === "escape") return; // the field's submit runs it; Esc comes as overlay.close
      if (e.key === "down" || e.key === "up") this.menu = (this.menu + (e.key === "down" ? 1 : n - 1)) % n;
      else if (plain) this.act(list.find((a) => a.press === e.key), cx);
      return taken();
    }
    if (e.key === "down" || e.key === "up") {
      const rows = this.rows(), { picks } = this.pick(rows), n = picks.length;
      if (n) {
        this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
        this.sel = picks[this.at].key;
        this.scroll.scroll_to_item(this.at === 0 ? 0 : rows.indexOf(picks[this.at]));
      }
      return taken();
    }
    if (this.filter || !plain) return;
    if (e.key === "space" && r?.tab) { this.peek(r); return taken(); }
    const ask = r?.agent?.status === "blocked" ? this.asks.current(r.agent.address)?.ask : null;
    if (/^[1-9]$/.test(e.key) && ask?.options.some((o) => o.key === e.key)) { this.asks.answer(r.agent, e.key, cx); return taken(); }
  }

  // ---- drawing ----

  row(t, r, on, cx) {
    const point = (over, cx) => { if (over && this.menu === null && this.sel !== r.key) { this.sel = r.key; cx.notify(); } };
    const a = r.agent, here = r.w?.active && r.tab?.active;
    const [mark, title, side] = a ? [statusMark(t, a.status, `go-mark-${a.address}`), this.label(a), a.space_name]
      : r.note ? [div().size(7).mx(3.5).rounded_full().flex_none().bg(t[LEVEL[r.note.level] ?? "accent"]), r.note.title, ago(Date.now() - r.note.at)]
        : r.tab ? [svg("icons/shell.svg").size(14).flex_none().text_color(t.dim), r.name, here ? "here" : ""]
          : [svg(icon("plus")).size(14).flex_none().text_color(t.dim), r.make, ""];
    const gone = r.note && isGone(r.note, terminals());
    return h_flex().id(`go-${r.key}`).h(ROW).mx(8).px(8).gap(10).flex_none().items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.pick)).on_hover(point)
      .on_click(() => this.open(r)).child(mark)
      .child(div().flex_1().min_w(0).truncate().text_color(gone ? t.dim : t.foreground).child(title))
      .when(Boolean(side), (el) => el.child(div().flex_none().max_w(110).truncate().text_size(12).text_color(t.dim).child(side)));
  }

  facts(t, pairs) {
    return v_flex().gap(5).children(pairs.filter(([, v]) => v).map(([name, value]) => h_flex().gap(10).items_center()
      .child(div().w(66).flex_none().text_color(t.dim).child(name))
      .child(typeof value === "string" ? div().min_w(0).truncate().child(value) : value)));
  }

  right(t, rows) {
    const d = this.detail, r = d && rows.find((x) => x.key === d.key);
    if (!r) return div();
    const box = v_flex().id(`detail-${d.key}`).size_full().min_w(0).gap(14).opacity(this.shown ? 1 : 0).transition("opacity", { duration: 90, easing: "ease-out" });
    const title = (text) => div().w_full().whitespace_normal().text_size(15).font_semibold().child(text);
    if (r.note) {
      const where = noteWhere(r.note), gone = isGone(r.note, terminals());
      return box.child(title(r.note.title))
        .child(this.facts(t, [["Space", where.group === "Other" ? null : where.group], ["Agent", r.note.who], ["When", `${ago(Date.now() - r.note.at)}${r.note.at > Date.now() - 60000 ? "" : " ago"}`]]))
        .when(where.group === "Other" && Boolean(r.note.body), (el) => el.child(div().w_full().whitespace_normal().text_color(t.muted).child(r.note.body)))
        .when(gone, (el) => el.child(div().text_color(t.dim).child("Its terminal has closed.")));
    }
    if (!r.tab) return box.child(title(r.make));
    const a = r.agent, { folder, branch } = this.where(r);
    const lines = tailOf(d.text);
    const waits = a && (a.status === "blocked" || this.asks.sent.has(a.address));
    const ask = waits ? this.asks.current(a.address)?.ask : null;
    return box.child(title(a ? this.label(a) : r.name))
      .child(this.facts(t, [
        ["Space", h_flex().gap(6).items_center().child(spaceMark(t, r.w)).child(r.w.name)],
        ["Branch", branch], ["Folder", a && branch ? null : shortFolder(folder, home())], ["Changes", diffMark(t, d.diff, 13)],
        ["Agent", a ? h_flex().gap(6).items_center().when(Boolean(a.program?.icon), (el) => el.child(programIcon(a.program, 13, t.foreground)))
          .child([a.program?.name, a.since ? (waits ? `waiting ${duration(Date.now() - a.since)}` : `${a.status} ${duration(Date.now() - a.since)}`) : null].filter(Boolean).join(" · ")) : null],
      ]))
      .when(Boolean(ask), (el) => el
        .when(ask.context.length > 0, (x) => x.child(div().w_full().whitespace_normal().text_color(t.muted).child(ask.context.join(" "))))
        .child(this.asks.body(t, a, { roomy: true })))
      .when(!ask && lines.length > 0, (el) => el.child(v_flex().id("detail-tail").flex_1().min_h(0).w_full().pt(12).border_t(1).border_color(t.border).overflow_hidden().justify_end()
        .font_family("Menlo").text_size(11).text_color(t.muted).children(lines.map((l) => div().h(16).flex_none().truncate().child(l || " ")))));
  }

  menuBox(t, r) {
    return v_flex().id("go-actions").absolute().right(8).bottom(44).w(250).py(5).rounded(11).bg(t.popover).border(1).border_color(t.input).shadow_lg()
      .children(this.actions(r).flatMap((a, i) => [...(a.line ? [rule(t)] : []),
        h_flex().id(`act-${i}`).h(30).mx(5).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer()
          .when(i === this.menu, (el) => el.bg(t.pick)).on_hover((over, cx) => { if (over && this.menu !== null && this.menu !== i) { this.menu = i; cx.notify(); } })
          .on_click((_e, cx) => { cx.stop_propagation(); this.act(a, cx); })
          .child(div().flex_1().text_color(a.danger ? t.blocked : t.foreground).child(a.label)).child(keyCap(t, a.key))]));
  }

  render(cx) {
    const t = look();
    this.asks.sync(agents().filter((a) => a.status === "blocked"), cx);
    const rows = this.rows(), { picks, now } = this.pick(rows);
    if (now) this.want(now.key, cx);
    const ask = now?.agent?.status === "blocked" ? this.asks.current(now.agent.address)?.ask : null;
    const hint = (label, keys, id, action) => h_flex().id(`hint-${id}`).gap(6).items_center().text_color(t.muted)
      .when(Boolean(action), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(action))
      .child(label).children(keys.map((k) => keyCap(t, k)));
    const notes = this.inbox && (shared("merdr.inbox") ?? []).length > 0;
    return sheet(t, this.inbox ? "lerdr-inbox" : "lerdr-goto").relative().track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      // Esc closes the actions first; with none, Herdr closes the panel.
      .when(this.menu !== null, (el) => el.on_action("overlay.close", (_e, cx) => this.toggleActions(cx)))
      .child(searchLine(t, this.input))
      .when(!picks.length, (el) => el.child(h_flex().h(MID).items_center().justify_center().child(
        this.filter ? empty(t, `Nothing matches “${this.filter}”.`, "Try a space, a tab or an agent's name.")
          : empty(t, "You're all caught up.", "Agents that need you or finish show up here."))))
      .when(picks.length > 0, (el) => el.child(h_flex().h(MID).min_h(0).items_start()
        .child(v_flex().id("go-list").w(LIST).h(MID).flex_none().pb(8).overflow_y_scrollbar().track_scroll(this.scroll).border_r(1).border_color(t.border)
          .children(rows.map((r) => (r.key ? this.row(t, r, r.key === this.sel, cx) : h_flex().h(HEAD).px(16).pt(8).gap(6).flex_none().items_center()
            .text_size(12).font_medium().text_color(t.dim).when(Boolean(r.space), (x) => x.child(spaceMark(t, r.space))).child(r.head)))))
        .child(v_flex().id("go-detail").flex_1().min_w(0).h(MID).p(20).child(this.right(t, rows)))))
      .child(h_flex().flex_none().h(38).px(16).gap(16).items_center().border_t(1).border_color(t.border).text_size(12)
        .child(div().flex_1())
        .when(notes, (el) => el.child(hint("Clear earlier", [], "clear", (_e, cx) => { setShared("merdr.inbox", []); cx.notify(); })))
        .when(ask?.options.length > 0 && !this.filter, (el) => el.child(hint("Answer", ask.options.length > 3 ? [`1–${ask.options.length}`] : ask.options.map((o) => o.key), "answer")))
        .when(Boolean(now), (el) => el.child(hint(now.make ? "Start" : "Open", ["↵"], "open", () => this.open(now)))
          .child(hint("Actions", ["⌘K"], "actions", (_e, cx) => this.toggleActions(cx)))))
      .when(this.menu !== null && Boolean(now), (el) => el.child(this.menuBox(t, now)));
  }
}
