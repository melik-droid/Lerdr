// lerdr: go to a workspace, a space, an agent or a tab (cmd-p), run a command,
// and answer an agent from there. A search over two columns: what there is on the left, what the picked one is
// doing or asking on the right. Up and Down pick, Enter goes; with the search
// empty, 1 to 9 answer and Space peeks; cmd-k lists what else can be done.
// The inbox (lerdr-inbox) is the same panel over what wants the person.
// After Herdr's own picker (Apache-2.0).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, ScrollHandle } from "gpui-base";
import { agents, spaces, panes, home, run, hc, props, closeOverlay, openOverlay, setShared, shared, terminals, checking } from "herdr";
import { agentLabel, stackTop, paneTitle, shortFolder, gotoRows, commandRows, finder, inboxRows, inboxRemove, noteWhere, noteState, isGone, tailOf, ago } from "./model.js";
import { Asks, programIcon } from "./ask.js";
import { look, icon, statusMark, spaceMark, diffMark, keyCap, duration, markColor, goGroup, GROUPS, peekAt } from "./look.js";
import { groupOf } from "./groups.js";
import { menuClosed } from "./menus.js";
import { sheet, searchLine, empty, rule, shortcut } from "./sheet.js";
import { readDiff } from "./git.js";

const MID = 436; // both columns' height
const CHIPS = 38; // the inbox's filters, taken from that height
const LIST = 320;
const ROW = 34, HEAD = 32;
const MAIL = 48; // an inbox row: two lines
const SHELLS = new Set(["zsh", "bash", "fish", "sh", "nu", "pwsh", "dash", "ksh", "tcsh"]);
// What else the panel can do. `action`: as keys.json writes it, for the key drawn.
const COMMANDS = [
  { make: "New tab", icon: "plus", action: "tab.new" },
  { make: "New space", icon: "plus", action: "space.new" },
  { make: "New workspace", icon: "plus", words: "group", go: () => openOverlay({ mod: "lerdr-sidebar", kind: "popup", width: 236, height: 260, props: { group: "new" } }) },
  { make: "Show changes", icon: "code", action: "lerdr-bar.changes", words: "diff git commit" },
  { make: "Show files", icon: "files", action: "lerdr-bar.files", words: "tree folder" },
  { make: "Show or hide the sidebar", icon: "sidebar", action: "lerdr-bar.sidebar", words: "toggle" },
  { make: "Open folder in an editor", icon: "folder", action: "mod.open:lerdr-open", words: "code cursor finder" },
  { make: "Inbox", icon: "inbox", action: "lerdr-bar.inbox", words: "notifications" },
  { make: "Past Claude sessions", icon: "history", action: "mod.open:lerdr-sessions", words: "resume history" },
  { make: "Notes", icon: "notes", action: "lerdr-status.notes" },
  { make: "Reopen the last closed tab", icon: "history", action: "lerdr-status.reopen", words: "undo" },
  { make: "Settings", icon: "settings", action: "app.settings", words: "look theme preferences" },
];
const start = (action) => { const [name, mod] = action.split(":"); run(name, mod ? { name: mod } : undefined); };
const count = (n) => (n === 1 ? "1 space" : `${n} spaces`);

let bound = false; // the keymap is the app's, so once is enough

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
    this.risen = false; // drawn a little high and clear once, then GPUI brings it in
    this.machines = [];
    this.scope = null; // the inbox: the workspace or space it is narrowed to
    this.scopes = [];
    this.input = InputState.new({ placeholder: this.inbox ? "Search the inbox" : "Go to a workspace, space or agent, or run a command" });
    this.input.on("change", (_e, cx) => {
      const value = this.input.value();
      if (value === this.filter) return;
      this.filter = value;
      this.sel = null;
      this.at = 0;
      this.scroll.scroll_to_item(1); // the selection is the first child
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => (this.menu === null ? this.open(this.picked()) : this.act(this.actions(this.picked())[this.menu], cx)));
    // Herdr keeps Tab for moving between fields, so key() never sees it.
    if (this.inbox && !bound) {
      try {
        cx.bind_keys([{ keystroke: "tab", action: "inbox.next", context: "LerdrInbox" }, { keystroke: "shift-tab", action: "inbox.prev", context: "LerdrInbox" }]);
      } catch {}
      bound = true;
    }
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    cx.timer.after(16, (cx) => { this.risen = true; cx.notify(); });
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

  // Herdr calls it too, when a press beside it closes it.
  close() {
    menuClosed(this.inbox ? "lerdr-inbox" : "lerdr-goto");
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
      const has = finder(this.filter), groups = shared(GROUPS), of = (id) => groupOf(groups, id);
      const group = (space) => groups?.list?.find((g) => g.id === of(space))?.name;
      // One just answered stays a moment, so its question can leave.
      const list = all.map((a) => (this.asks.sent.has(a.address) ? { ...a, status: "blocked", since: this.asks.sent.get(a.address).agent.since } : a));
      const view = inboxRows({ agents: list, notes: shared("merdr.inbox") ?? [], spaces: sp, groups, groupOf: of, scope: this.scope,
        keep: (r, w) => (r.agent ? has(group(w?.id), w?.name, this.label(r.agent), r.agent.program?.name) : has(group(w?.id), w?.name, r.live && this.label(r.live), ...r.notes.flatMap((n) => [n.title, n.body, n.who]))) });
      this.scopes = view.scopes;
      this.scope = view.scope;
      return view.rows.map((r) => (r.agent ? { ...r, key: `agent-${r.agent.address}`, ...tabs.get(r.agent.tab) } : r.note ? { ...r, key: `note-${r.live?.address ?? r.note.id}` } : r));
    }
    // A tab without an agent: the name it was given, else its folder, else what runs in it.
    const tabName = (tab) => {
      const pane = ps.find((p) => p.tab === tab.id && p.focused) ?? ps.find((p) => p.tab === tab.id);
      return tab.named ? tab.name : SHELLS.has(pane?.program?.name) ? shortFolder(pane?.cwd, home()) || pane.program.name
        : paneTitle(pane, home()) || shortFolder(pane?.cwd, home()) || `Tab ${tab.name}`;
    };
    const out = gotoRows({ spaces: sp, agents: all, labelOf: this.label, tabName, filter: this.filter, groups: shared(GROUPS), groupOf: (id) => groupOf(shared(GROUPS), id) });
    const commands = commandRows([...COMMANDS.slice(0, 2), ...this.machines.map((m) => ({ make: `New space on ${m}`, icon: "server", go: () => run("space.new", { machine: m }) })), ...COMMANDS.slice(2)], this.filter)
      .map((c) => ({ ...c, key: `do-${c.make}`, go: c.go ?? (() => start(c.action)) }));
    return commands.length ? [...out, { head: "Commands" }, ...commands] : out;
  }

  // The picked row. When it goes, the one that takes its place is picked: in the
  // inbox, after an answer, that is the next agent that waits.
  pick(rows) {
    const picks = rows.filter((r) => r.key);
    let i = this.sel === null ? -1 : picks.findIndex((r) => r.key === this.sel);
    if (i < 0 && this.sel === null && !this.filter && !this.inbox && picks[0]?.agent?.status !== "blocked") i = picks.findIndex((r) => r.w?.active && r.tab?.active);
    // An answered agent has left: on to the next one that waits.
    if (i < 0 && this.inbox && this.sel?.startsWith("agent-")) i = picks.findIndex((r) => r.agent?.status === "blocked");
    if (i < 0) i = Math.max(0, Math.min(this.at, picks.length - 1));
    this.at = i;
    this.sel = picks[i]?.key ?? null;
    return { picks, now: picks[i] ?? null };
  }

  // Narrows the inbox to a workspace or a space; `by` steps through them.
  narrow(id, cx) {
    this.scope = id;
    this.sel = null;
    this.at = 0;
    this.scroll.scroll_to_item(1); // the selection is the first child
    cx.notify();
  }

  step(by, cx) {
    const n = this.scopes.length, at = this.scopes.findIndex((s) => s.id === this.scope);
    if (n) this.narrow(this.scopes[(Math.max(0, at) + by + n) % n].id, cx);
  }

  picked() {
    return this.pick(this.rows()).now;
  }

  where(r) {
    const ps = panes();
    const a = r?.agent ?? r?.live;
    const pane = a ? ps.find((p) => p.pane === a.pane) : ps.find((p) => p.tab === r?.tab?.id && p.focused) ?? ps.find((p) => p.tab === r?.tab?.id);
    return { pane, folder: pane?.cwd || r?.w?.folder || null, machine: r?.w?.machine ?? null, branch: pane?.branch ?? r?.w?.branch ?? null, terminal: a?.address ?? pane?.terminal ?? null };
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
        again ? this.detail?.diff ?? null : r.agent || r.tab || r.live ? readDiff(folder, machine) : null,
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
    run("overlay.close"); // a peek this was opened over
    if (r.group) goGroup(r.group.id);
    else if (r.whole) run("space.select", { id: r.w.id });
    else if (r.agent) run("pane.focus", { pane: r.agent.pane });
    else if (r.tab) run("tab.select", { id: r.tab.id });
    else if (r.note) run(r.note.action.name, r.note.action.args ?? {});
    else r.go?.();
  }

  // { label, key (drawn), press (typed), run }, "-" for a line.
  actions(r) {
    if (!r) return [];
    if (r.note) return [
      ...(r.note.action?.name && !isGone(r.note, terminals()) ? [{ label: "Open", key: "↵", run: () => this.open(r) }] : []),
      ...(r.live ? [{ label: "Peek without leaving", key: "Space", press: "space", run: () => this.peek(r) }] : []),
      { label: "Remove from the inbox", key: "R", press: "r", stay: true, run: () => setShared("merdr.inbox", inboxRemove(shared("merdr.inbox"), ...r.notes.map((n) => n.id))) }];
    if (r.group) return [{ label: "Open", key: "↵", run: () => this.open(r) },
      { label: "Edit workspace…", key: "E", press: "e", run: () => { this.close();
        openOverlay({ mod: "lerdr-sidebar", kind: "popup", width: 236, height: 260, props: { group: r.group.id } }); } }];
    if (!r.tab) return [{ label: r.make ?? "Open", key: "↵", run: () => this.open(r) }];
    const { folder, machine, branch, terminal } = this.where(r);
    return [
      { label: "Open", key: "↵", run: () => this.open(r) },
      ...(terminal ? [{ label: "Peek without leaving", key: "Space", press: "space", run: () => this.peek(r) }] : []),
      ...(r.agent ? [{ label: r.agent.pinned ? "Unpin" : "Pin to the top", key: "P", press: "p", stay: true, run: () => run("terminal.pin", { terminal: r.agent.address, pinned: !r.agent.pinned }) }] : []),
      ...(folder ? [{ label: "Open in editor…", key: "E", press: "e", line: true, run: () => { this.close();
        openOverlay({ mod: "lerdr-open", kind: "popup", at: "top", offset: 96, width: 400, height: 0.8, props: { folder, machine } }); } }] : []),
      { label: "Show changes", key: "D", press: "d", line: !folder, run: () => { this.open(r); run("lerdr-bar.changes"); } },
      ...(branch ? [{ label: this.copied ? "Copied" : "Copy branch name", key: "B", press: "b", stay: true, run: (cx) => { cx.write_to_clipboard(branch); this.copied = true; } }] : []),
      ...(r.whole ? [] : [{ label: "Close tab", key: "⌃D", line: true, danger: true, run: () => this.closeTab(r) }]),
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
    run("overlay.close"); // the peek before this one
    const a = r.agent ?? r.live;
    peekAt(terminal, a ? this.label(a) : r.name);
  }

  closeTab(r) {
    if (!r?.tab || r.whole) return;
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
        this.scroll.scroll_to_item(this.at === 0 ? 1 : rows.indexOf(picks[this.at]) + 1);
      }
      return taken();
    }
    if (this.filter || !plain) return;
    if (e.key === "space" && (r?.tab || r?.live)) { this.peek(r); return taken(); }
    const ask = r?.agent?.status === "blocked" ? this.asks.current(r.agent.address)?.ask : null;
    if (/^[1-9]$/.test(e.key) && ask?.options.some((o) => o.key === e.key)) { this.asks.answer(r.agent, e.key, cx); return taken(); }
  }

  // ---- drawing ----

  row(t, r, cx) {
    const point = (over, cx) => { if (over && this.menu === null && this.sel !== r.key) { this.sel = r.key; cx.notify(); } };
    const a = r.agent, here = r.w?.active && r.tab?.active;
    const [mark, title, side] = a ? [statusMark(t, a.status, `go-mark-${a.address}`), this.label(a), a.space_name]
        : r.group ? [this.dot(t, r.group).mx(3), r.group.name, r.here ? "here" : count(r.spaces.length)]
        : r.whole ? [div().w(14).flex().justify_center().flex_none().child(spaceMark(t, r.w)), r.name, r.w.active ? "here" : r.side]
        : r.tab ? [svg("icons/shell.svg").size(14).flex_none().text_color(t.dim), r.name, here ? "here" : ""]
          : [svg(icon(r.icon)).size(14).flex_none().text_color(t.dim), r.make, ""];
    const press = r.make && r.action ? shortcut(r.action) : "";
    return h_flex().id(`go-${r.key}`).h(ROW).mx(8).px(8).gap(10).flex_none().items_center().rounded(7).cursor_pointer()
      .on_hover(point)
      .on_click(() => this.open(r)).child(mark)
      .child(div().flex_1().min_w(0).truncate().child(title))
      .when(Boolean(side), (el) => el.child(div().flex_none().max_w(110).truncate().text_size(12).text_color(t.dim).child(side)))
      .when(Boolean(press), (el) => el.child(keyCap(t, press)));
  }

  // An inbox row, like a mail: what it is about, and under it where and what. What
  // wants the person is in full color, the rest is read.
  mail(t, r) {
    const a = r.agent, state = a ? a.status : noteState(r.note), gone = !a && isGone(r.note, terminals());
    const what = a ? (state === "done" ? "Finished" : "Needs you") : state === "done" ? "Finished" : state === "blocked" ? "Needed you" : r.note.who ? r.note.title : r.note.body;
    const mark = a ? statusMark(t, state, `go-mark-${a.address}`)
      : svg(icon(state === "done" ? "status-done" : state === "blocked" || r.note.level === "error" ? "status-need" : "inbox")).size(14).flex_none().text_color(r.note.level === "error" ? t.blocked : t.dim);
    return h_flex().id(`go-${r.key}`).h(MAIL).mx(8).px(8).gap(10).flex_none().items_center().rounded(7).cursor_pointer()
      .on_hover((over, cx) => { if (over && this.menu === null && this.sel !== r.key) { this.sel = r.key; cx.notify(); } })
      .on_click(() => this.open(r)).child(div().h(37).pt(2).flex_none().child(mark))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().h(18).gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().when(Boolean(a), (el) => el.font_medium()).text_color(a ? t.foreground : gone ? t.dim : t.muted).child(a ? this.label(a) : r.live ? this.label(r.live) : r.note.who ?? r.note.title))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(a ? (a.since ? duration(Date.now() - a.since) : "") : ago(Date.now() - r.note.at))))
        .child(div().h(18).truncate().text_size(12).text_color(t.dim).child([r.place, what, r.notes?.length > 1 ? `${r.notes.length - 1} earlier` : ""].filter(Boolean).join(" · ").split("\n", 1)[0])));
  }

  // The inbox's filters: all, the workspaces, and the picked one's spaces.
  chips(t) {
    const now = this.scopes.find((s) => s.id === this.scope), open = now?.parent ?? now?.id;
    const chip = (s) => h_flex().id(`scope-${s.id}`).flex_none().h(24).px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .when(s.id === this.scope, (el) => el.bg(t.pick)).when(s.id !== this.scope, (el) => el.text_color(t.muted).hover((x) => x.bg(t.point).text_color(t.foreground)))
      .on_click((_e, cx) => this.narrow(s.id, cx))
      .child(s.group?.name ?? s.space?.name ?? "All").child(div().text_color(t.dim).child(String(s.count)));
    const under = this.scopes.filter((s) => s.parent && s.parent === open);
    return h_flex().id("go-scopes").flex_none().h(CHIPS).px(8).gap(2).items_center().border_b(1).border_color(t.border).text_size(12).overflow_x_scrollbar()
      .children(this.scopes.filter((s) => !s.parent).map(chip))
      .when(under.length > 0, (el) => el.child(div().flex_none().w(1).h(14).mx(6).bg(t.border)).children(under.map(chip)));
  }

  // One selection springs to the picked row, as in the sidebar. A search or a
  // filter draws a new list, so there it starts in place.
  slider(t, rows) {
    const at = stackTop(rows.map((r) => (r.key ? (this.inbox ? MAIL : ROW) : HEAD)), rows.findIndex((r) => r.key === this.sel));
    if (!at) return div();
    return div().id(`go-pick-${this.scope ?? ""}-${this.filter}`).absolute().left(8).right(8).h(at.height).rounded(7).bg(t.pick)
      .top(at.top + (rows[0]?.head ? 0 : 8)).spring("top", { response: 180, damping: 0.95 });
  }

  dot(t, group) {
    return div().size(8).flex_none().rounded_full().bg(markColor(t, group.color));
  }

  facts(t, pairs) {
    return v_flex().gap(5).children(pairs.filter(([, v]) => v).map(([name, value]) => h_flex().gap(10).items_center().when(name === "Earlier", (el) => el.items_start())
      .child(div().w(74).flex_none().text_color(t.dim).child(name))
      .child(typeof value === "string" ? div().min_w(0).truncate().child(value) : value)));
  }

  right(t, rows) {
    const d = this.detail, r = d && rows.find((x) => x.key === d.key);
    if (!r) return div();
    const box = v_flex().id(`detail-${d.key}`).size_full().min_w(0).gap(14).opacity(this.shown ? 1 : 0).transition("opacity", { duration: 90, easing: "ease-out" });
    const title = (text) => div().w_full().whitespace_normal().text_size(15).font_semibold().child(text);
    const all = shared(GROUPS), group = r.w && all?.list?.find((g) => g.id === groupOf(all, r.w.id));
    const space = r.w ? h_flex().gap(6).items_center().child(spaceMark(t, r.w)).child(r.w.name).when(Boolean(group), (el) => el.child(div().text_color(t.dim).child(`in ${group.name}`))) : null;
    // An earlier note: when it happened, each time, and what its agent shows now.
    if (r.note && r.live) {
      const { branch } = this.where(r), lines = tailOf(d.text, 10 - Math.min(4, r.notes.length)), WORD = { done: "Finished", blocked: "Needed you" };
      return box.child(title(this.label(r.live)))
        .child(this.facts(t, [["Space", space], ["Branch", branch], ["Changes", diffMark(t, d.diff, 13)],
          ["Now", [r.live.status === "idle" ? "Idle" : "Working", r.live.since ? duration(Date.now() - r.live.since) : ""].filter(Boolean).join(" · ")],
          ["Earlier", v_flex().gap(3).children(r.notes.slice(0, 4).map((n) => h_flex().gap(8).child(WORD[noteState(n)] ?? n.title).child(div().text_color(t.dim).child(ago(Date.now() - n.at)))))]]))
        .when(lines.length > 0, (el) => el.child(this.tail(t, lines)));
    }
    if (r.note) {
      const where = noteWhere(r.note), gone = isGone(r.note, terminals());
      return box.child(title(r.note.who ?? r.note.title))
        .child(this.facts(t, [["Space", space ?? (where.group === "Other" ? null : where.group)], ["What", r.note.who ? r.note.title : null], ["When", `${ago(Date.now() - r.note.at)}${r.note.at > Date.now() - 60000 ? "" : " ago"}`]]))
        .when(where.group === "Other" && Boolean(r.note.body), (el) => el.child(div().w_full().whitespace_normal().text_color(t.muted).child(r.note.body)))
        .when(gone, (el) => el.child(div().text_color(t.dim).child("Its terminal has closed.")));
    }
    if (r.group) return box.child(title(r.group.name))
      .child(r.spaces.length ? v_flex().gap(8).children(r.spaces.map((w) => h_flex().gap(8).items_center().child(spaceMark(t, w))
        .child(div().min_w(0).truncate().child(w.name)).child(div().flex_1())
        .children(agents().filter((a) => a.space === w.id && a.status !== "idle").map((a) => statusMark(t, a.status, `go-in-${a.address}`, 12)))))
        : div().text_color(t.dim).child("No spaces in this workspace yet."));
    if (!r.tab) return box.child(title(r.make ?? r.name));
    const a = r.agent, { folder, branch } = this.where(r);
    const lines = tailOf(d.text);
    const waits = a && (a.status === "blocked" || this.asks.sent.has(a.address));
    const ask = waits ? this.asks.current(a.address)?.ask : null;
    return box.child(title(a ? this.label(a) : r.name))
      .child(this.facts(t, [
        ["Space", space],
        ["Branch", branch], ["Folder", a && branch ? null : shortFolder(folder, home())], ["Changes", diffMark(t, d.diff, 13)],
        ["Agent", a ? h_flex().gap(6).items_center().when(Boolean(a.program?.icon), (el) => el.child(programIcon(a.program, 13, t.foreground)))
          .child([a.program?.name, a.since ? (waits ? `waiting ${duration(Date.now() - a.since)}` : `${a.status} ${duration(Date.now() - a.since)}`) : null].filter(Boolean).join(" · ")) : null],
      ]))
      .when(Boolean(ask), (el) => el
        .child(this.asks.body(t, a, { roomy: true })))
      .when(!ask && lines.length > 0, (el) => el.child(this.tail(t, lines)));
  }

  // A terminal's last lines.
  tail(t, lines) {
    return v_flex().id("detail-tail").flex_1().min_h(0).w_full().pt(12).border_t(1).border_color(t.border)
      .child(v_flex().flex_1().min_h(0).overflow_hidden().justify_end().font_family("Menlo").text_size(11).text_color(t.muted).children(lines.map((l) => div().h(16).flex_none().truncate().child(l || " "))));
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
    const tall = this.scopes.length ? MID - CHIPS : MID;
    const ask = now?.agent?.status === "blocked" ? this.asks.current(now.agent.address)?.ask : null;
    const hint = (label, keys, id, action) => h_flex().id(`hint-${id}`).gap(6).items_center().text_color(t.muted)
      .when(Boolean(action), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(action))
      .child(label).children(keys.map((k) => keyCap(t, k)));
    const notes = this.inbox && (shared("merdr.inbox") ?? []).length > 0;
    return sheet(t, this.inbox ? "lerdr-inbox" : "lerdr-goto").relative().track_focus(this.handle)
      // The frame is drawn here (mod.json: frame none), so it comes in with what it holds.
      .rounded(10).border(1).border_color(t.border).shadow_lg()
      .top(this.risen ? 0 : -8).opacity(this.risen ? 1 : 0)
      .transition("top", { duration: 140, easing: "ease-out" }).transition("opacity", { duration: 100, easing: "ease-out" })
      .on_key_down((e, cx) => this.key(e, cx))
      .when(this.inbox, (el) => el.key_context("LerdrInbox").on_action("inbox.next", (_e, cx) => this.step(1, cx)).on_action("inbox.prev", (_e, cx) => this.step(-1, cx)))
      // Esc closes the actions first; with none, Herdr closes the panel.
      .when(this.menu !== null, (el) => el.on_action("overlay.close", (_e, cx) => this.toggleActions(cx)))
      .child(searchLine(t, this.input))
      .when(this.scopes.length > 0, (el) => el.child(this.chips(t)))
      .when(!picks.length, (el) => el.child(h_flex().h(tall).items_center().justify_center().child(
        this.filter ? empty(t, `Nothing matches “${this.filter}”.`, "Try a workspace, a space, an agent or a command.")
          : empty(t, "You're all caught up.", "Agents that need you or finish show up here."))))
      .when(picks.length > 0, (el) => el.child(h_flex().h(tall).min_h(0).items_start()
        .child(v_flex().id("go-list").relative().w(LIST).h(tall).flex_none().pb(8).when(!rows[0]?.head, (el) => el.pt(8)).overflow_y_scrollbar().track_scroll(this.scroll).border_r(1).border_color(t.border)
          .child(this.slider(t, rows))
          .children(rows.map((r) => (r.key ? (this.inbox ? this.mail(t, r) : this.row(t, r, cx)) : this.inbox
            ? h_flex().h(HEAD).px(16).pt(8).gap(8).flex_none().items_center().text_size(12).when(Boolean(r.group), (x) => x.child(div().w(14).flex_none().flex().justify_center().child(this.dot(t, r.group))))
              .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(r.head)).child(div().flex_none().text_color(t.dim).child(String(r.count)))
            : h_flex().h(HEAD).px(16).pt(8).gap(6).flex_none().items_center()
            .text_size(12).font_medium().text_color(t.dim).when(Boolean(r.space), (x) => x.child(spaceMark(t, r.space))).child(r.head)
            .when(Boolean(r.side), (x) => x.child(div().font_normal().child(`in ${r.side}`)))))))
        .child(v_flex().id("go-detail").flex_1().min_w(0).h(tall).p(20).child(this.right(t, rows)))))
      .child(h_flex().flex_none().h(38).px(16).gap(16).items_center().border_t(1).border_color(t.border).text_size(12)
        .child(div().flex_1())
        .when(this.scopes.length > 0, (el) => el.child(hint("Filter", ["⇥"], "filter", (_e, cx) => this.step(1, cx))))
        .when(notes, (el) => el.child(hint("Clear earlier", [], "clear", (_e, cx) => { setShared("merdr.inbox", []); cx.notify(); })))
        .when(ask?.options.length > 0 && !this.filter, (el) => el.child(hint("Answer", ask.options.length > 3 ? [`1–${ask.options.length}`] : ask.options.map((o) => o.key), "answer")))
        .when(Boolean(now), (el) => el.child(hint(now.make ? "Run" : "Open", ["↵"], "open", () => this.open(now)))
          .child(hint("Actions", ["⌘K"], "actions", (_e, cx) => this.toggleActions(cx)))))
      .when(this.menu !== null && Boolean(now), (el) => el.child(this.menuBox(t, now)));
  }
}
