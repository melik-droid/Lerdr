// lerdr's sidebar, drawn straight on the glass. Nested: every space with its
// agents under it. Separate: spaces above, agents below. In both, an agent that
// needs you shows its question under its row and is answered there. The Display
// menu beside the Spaces heading picks the view. Spaces can be kept in groups,
// shown one at a time and picked at the bottom (see groups.js).
//
// Props: {} the list; { head: true } the line beside the window buttons;
// { display: true } the Display menu; { add: true } the + menu; { group: id or
// "new", take: spaces for the new one } the window for one group.
//
// The rows are one flat list (see spaceRows and agentRows in model.js), each in
// a slot whose height opens and closes it. Behind them one selection slides.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, terminals, spaces, machines, panes, focused, run, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, keys, window, settings, layoutOptions } from "herdr";
import { ROWS, spaceRows, pinnedRows, agentRows, rowSpot, arrivals, agentLabel, attention, topStatus } from "./model.js";
import { look, icon, iconButton, keyCap, spaceMark, spaceLabel, statusMark, duration, narrow, viewOf, stop, markColor, groupsNow, goGroup, sidebarWidth, GROUPS, PALETTE, spaceKey, peekAt } from "./look.js";
import { groupOf, inGroup, stepGroup, waiting } from "./groups.js";
import { GroupForm } from "./group.js";
import { menuClosed, opens, under, over } from "./menus.js";
import { sheet, section, row as menuRow, rule, alpha, shortcut, numberKey } from "./sheet.js";
import { Asks } from "./ask.js";
import { Refs } from "./refs.js";
import { swipe, still } from "./swipe.js";

const PAD = 10; // the list's margin on both sides
const FOLD = { duration: 220, easing: "ease-in-out" };
const PAGE = { response: 300, damping: 1 }; // workspaces sliding past; damping 1 never shows past the edge
const PAGE_MS = 700; // by then it rests

// The spring's width while the sidebar slides: it keeps its full width, pinned to
// the column's right edge, so it leaves under the window's edge.
function ride(el) {
  const full = shared("merdr.sidebar.slide");
  return v_flex().size_full().min_h(0).relative()
    .child(full ? el.absolute().top(0).bottom(0).right(0).w(full) : el.size_full());
}

const FORM = { first: 230, more: 146 }; // the New workspace popup's height; the first explains itself

export default class Sidebar extends View {
  // Its popups (Display, New space, a workspace) are copies of this mod too.
  async close() { menuClosed(props()?.menu); }

  init(_props, cx) {
    const p = props() ?? {};
    if (p.group) this.form = new GroupForm(p.group, cx);
    if (p.head || p.display || p.add || p.group) return;
    this.refs = new Refs(cx);
    this.asks = new Asks("ask");
    this.known = {}; // list -> rows seen settled, for the entrance of new ones
    this.heights = new Map(); // rows whose height depends on their text -> what they measured
    // list -> its ScrollHandle: every workspace's page keeps its own place.
    this.scrolls = Object.fromEntries(["all", ...(shared(GROUPS)?.list ?? []).map((g) => g.id)]
      .flatMap((id) => [`spaces-${id}`, `agents-${id}`]).map((id) => [id, ScrollHandle.new()]));
    this.spots = {}; // list -> where its selection last sat
    this.revealed = {};
    this.page = null; // the group shown, and its place among the groups
    this.place = 0;
    this.passing = new Set(); // the groups drawn while the pages slide
    this.trip = 0;
    this.names = {}; // group -> how wide its name is in the bottom row
    this.cut = 0; // counts up when the pages must change places without sliding
    this.swipe = still();
    this.fed = false;
    this.pressed = null; // a space being dragged
    this.over = null;
    this.hover = null;
    this.states = null; // agent -> its last status, to see one finish
    this.lit = new Map(); // agents that just finished -> 1, then 0 while the light goes
    this.marked = new Set(); // spaces picked with cmd-click, to move together
    try { this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]")); } catch { this.folded = new Set(); }
    // The times beside the agents.
    cx.timer.every(30000, (cx) => { if (window()?.visible !== false) cx.notify(); });
    cx.timer.every(1500, (cx) => { if (window()?.visible !== false) this.asks.refresh(agents().filter((a) => a.status === "blocked"), cx); });
  }

  // ---- menus ----

  set(patch) {
    setShared("lerdr.view", { ...viewOf(), ...patch });
  }

  displayMenu(t) {
    const v = viewOf();
    const choice = (key, options) => h_flex().mx(10).mb(6).p(2).gap(2).rounded(8).bg(t.point).children(options.map(([value, label]) =>
      div().id(`${key}-${value}`).flex_1().h(26).flex().items_center().justify_center().rounded(6).cursor_pointer().text_size(12.5)
        .when(v[key] === value, (el) => el.bg(t.pick).text_color(t.foreground).font_medium())
        .when(v[key] !== value, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
        .on_click((_e, cx) => { this.set({ [key]: value }); cx.notify(); }).child(label)));
    const toggle = (key, label) => h_flex().id(`show-${key}`).h(30).mx(5).px(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.point))
      .on_click((_e, cx) => { this.set({ [key]: !v[key] }); cx.notify(); })
      .child(div().flex_1().child(label))
      .child(div().relative().w(26).h(16).flex_none().rounded(8).bg(v[key] ? t.accent : t.input)
        .child(div().id(`knob-${key}`).absolute().top(2).left(v[key] ? 12 : 2).size(12).rounded_full().bg("#ffffff")
          .transition("left", { duration: 120, easing: "ease-out" })));
    return sheet(t, "sidebar-display").py(5).text_size(13)
      .child(section(t, "Sidebar").px(13).pt(5))
      .child(choice("mode", [["nested", "Nested"], ["separate", "Separate"]]))
      .when(v.mode === "separate", (el) => el.child(section(t, "Sort agents").px(13).pt(2))
        .child(choice("sort", [["priority", "Priority"], ["grouped", "By space"]])))
      .child(rule(t))
      .child(toggle("idle", "Idle agents"))
      .child(toggle("branch", "Branch names"));
  }

  addMenu(t) {
    const space = spaces().find((s) => s.active);
    const folder = panes().find((p) => p.focused)?.cwd;
    const worktree = (action, size) => () => openOverlay({ mod: "worktree", kind: "dialog", ...size, props: { space: space?.id, folder, action } });
    const item = (id, file, title, go) => menuRow(t, {
      id, compact: true, title, icon: svg(icon(file)).size(15).text_color(t.muted),
      onClick: () => { closeOverlay(props().overlay); go(); },
    });
    return sheet(t, "sidebar-add").py(5)
      .child(item("add-space", "folder-plus", "New space", () => run("space.new")))
      .when(Boolean(space), (el) => el
        .child(item("add-worktree", "git-branch", "New worktree…", worktree("new", { width: 460, height: 280 })))
        .child(item("add-worktree-open", "git-branch", "Open worktree…", worktree("open", { width: 560, height: 480 }))))
      .child(rule(t))
      .child(item("add-machine", "server", "Add machine…", () => run("mod.open", { name: "machine-add" })));
  }

  // ---- the top ----

  head(t) {
    if (narrow()) return div();
    return ride(h_flex().id("sidebar-head").items_center().justify_end().pr(PAD)
      .child(iconButton(t, "sidebar-hide", "sidebar", () => run("lerdr-bar.sidebar")).tooltip(`Hide sidebar (${shortcut("lerdr-bar.sidebar")})`)));
  }

  // Go to and the inbox: a line each, or an icon each on the rail.
  tops(t, rail) {
    const { blocked, done } = attention(agents());
    const count = layoutOptions().bell_counts === "needs" ? blocked.length : blocked.length + done.length;
    const line = (id, file, label, key, tip, name, n = 0) => {
      const go = () => run("mod.open", { name });
      const tone = blocked.length ? t.blocked : t.dim;
      if (rail) return h_flex().flex_none().justify_center().child(opens(h_flex().id(id).relative().w(32).h(28).rounded(7).items_center().justify_center()
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.point).text_color(t.foreground)).tooltip(tip), name, go)
        .child(svg(icon(file)).size(15))
        .when(n > 0, (el) => el.child(div().absolute().top(3).right(3).size(7).rounded_full().bg(tone))));
      return opens(h_flex().id(id).h(ROWS.agent).px(8).gap(8).flex_none().items_center().rounded(7).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.point).text_color(t.foreground)), name, go)
        .child(svg(icon(file)).size(14).flex_none()).child(div().flex_1().child(label))
        .when(n > 0, (el) => el.child(div().flex_none().text_size(12).font_medium().text_color(tone).child(n > 99 ? "99+" : String(n))))
        .when(Boolean(key), (el) => el.child(keyCap(t, key)));
    };
    const said = [blocked.length && `${blocked.length} need${blocked.length === 1 ? "s" : ""} you`, done.length && `${done.length} finished`].filter(Boolean).join(", ");
    return v_flex().flex_none().px(rail ? 0 : PAD).gap(rail ? 2 : 0)
      .child(line("go-to", "search", "Go to", shortcut("mod.open:lerdr-goto"), "Go to", "lerdr-goto"))
      .child(line("inbox", "inbox", "Inbox", shortcut("lerdr-bar.inbox"), said ? `Inbox: ${said}` : "Inbox", "lerdr-inbox", count));
  }

  heading(t, group) {
    const menu = (name, file, height) => opens(iconButton(t, name, file, null, 24), name,
      (button) => openOverlay({ mod: "lerdr-sidebar", kind: "popup", at: under(button), width: 236, height, props: { [name]: true, menu: name } })).text_color(t.dim);
    return h_flex().flex_none().h(34).pt(8).pl(PAD + 8).pr(PAD + 2).items_center().text_size(12).font_medium().text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(group?.name ?? "Spaces"))
      .child(menu("display", "display", 260).tooltip("Display"))
      .child(menu("add", "plus", 220).tooltip("New space or machine"));
  }

  // ---- groups ----

  // The groups along the bottom: the shown one by name, the others as dots, with
  // the "needs you" mark beside one where an agent waits. On the rail, one column.
  groupBar(t, groups, rail) {
    const form = (group, at = "pointer") => openOverlay({ mod: "lerdr-sidebar", kind: "popup", at, width: 236, height: 260, props: { group, menu: `group-${group}` } });
    const create = (button) => form("new", over(button, cells.length ? FORM.more : FORM.first, settings()?.zoom || 1));
    const calls = groups?.list?.length ? waiting(groups, agents()) : new Set();
    const cells = (groups?.list ?? []).map((g) => {
      const on = g.id === groups.at, needs = calls.has(g.id);
      // The name opens beside the dot as the page slides in: its box goes from the
      // dot's margin to the width the name measured.
      const wide = this.names[g.id];
      return h_flex().id(`group-${g.id}`).relative().h(26).pl(9).flex_none().items_center().rounded(7).cursor_pointer()
        .when(!on, (el) => el.hover((s) => s.bg(t.point)))
        .tooltip(needs ? `${g.name}: an agent needs you` : g.name)
        .on_click((_e, cx) => { goGroup(g.id); cx.notify(); }).on_mouse_down("right", () => form(g.id))
        .child(div().id(`group-on-${rail}-${g.id}`).absolute().top(0).bottom(0).left(0).right(0).rounded(7).bg(t.pick)
          .opacity(on ? 1 : 0).transition("opacity", { duration: 180, easing: "ease-out" }))
        .child(div().size(8).flex_none().rounded_full().bg(markColor(t, g.color)))
        .when(rail, (el) => el.child(div().w(9).flex_none()))
        .when(!rail, (el) => el.child(h_flex().id(`group-name-${g.id}`).h_full().flex_none().items_center().overflow_hidden()
          .when(!on || Boolean(wide), (x) => x.w(on ? wide : 9)).when(Boolean(wide), (x) => x.transition("width", { duration: 240, easing: "ease-out" }))
          .opacity(on ? 1 : 0).transition("opacity", { duration: 180, easing: "ease-out" })
          .child(div().id(`group-text-${g.id}`).flex_none().pl(5).pr(9).on_size_change((size, cx) => {
            const width = Math.ceil(size.width / (settings()?.zoom || 1));
            if (this.names[g.id] !== width) { this.names[g.id] = width; cx.notify(); }
          }).child(div().max_w(96).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(g.name)))))
        .when(needs, (el) => el.child(div().flex_none().pr(6).child(statusMark(t, "blocked", `group-mark-${g.id}`, 12))));
    });
    const add = opens(iconButton(t, "group-add", "plus", null, 24), "group-new", create).text_color(t.dim).tooltip(cells.length ? "New workspace" : "New workspace, to keep spaces apart");
    if (rail) return v_flex().flex_none().py(8).gap(2).items_center().children(cells).child(add);
    // Before the first group a bare + would say nothing: it is spelled out.
    if (!cells.length) return h_flex().flex_none().h(40).px(PAD).items_center().justify_center()
      .child(opens(h_flex().id("group-first").h(26).px(9).gap(6).items_center().rounded(7).cursor_pointer().text_size(12.5).text_color(t.dim)
        .hover((s) => s.bg(t.point).text_color(t.foreground)).tooltip("Keep spaces apart, like work and home"), "group-new", create)
        .child(svg(icon("plus")).size(12)).child("New workspace"));
    return h_flex().flex_none().h(40).px(PAD).gap(2).items_center()
      .child(div().w(24).flex_none()) // as wide as the +, so the groups sit in the middle
      .child(h_flex().id("groups").flex_1().min_w(0).items_center().overflow_x_scroll()
        .child(h_flex().flex_none().mx_auto().gap(2).items_center().children(cells)))
      .child(add);
  }

  // ---- rows ----

  toggle(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("folded", JSON.stringify([...this.folded].slice(-200)));
    cx.notify();
  }

  hovers(el, key, height, t, on = false) {
    // The hover background fades in and out (GPUI animates opacity, not color).
    return el
      .child(div().id(`hover-${key}`).absolute().top(0).left(0).right(0).h(height).rounded(7).bg(t.point)
        .opacity(this.hover === key && !on ? 1 : 0).transition("opacity", { duration: 120, easing: "ease-out" }))
      .on_hover((h, cx) => {
        if (h) this.hover = key;
        else if (this.hover === key) this.hover = null;
        cx.notify();
      });
  }

  // An agent that finishes out of sight lights its row up once. The light is
  // drawn full, then GPUI fades it; after that nothing of it is left.
  finishes(all, cx) {
    const was = this.states;
    this.states = new Map(all.map((a) => [a.address, a.status]));
    for (const a of all) {
      if (a.status !== "done" || a.focused || !was?.has(a.address) || was.get(a.address) === "done" || this.lit.has(a.address)) continue;
      this.lit.set(a.address, 1);
      cx.timer.after(200, (cx) => { this.lit.set(a.address, 0); cx.notify(); });
      cx.timer.after(1300, (cx) => { this.lit.delete(a.address); cx.notify(); });
    }
  }

  chevron(t, id, open, onClick) {
    return div().id(id).size(18).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.pick).text_color(t.foreground)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(icon(open ? "chevron-down" : "chevron-right")).size(11));
  }

  sectionRow(t, r) {
    return h_flex().id(r.key).h(ROWS.section).px(8).pt(8).gap(6).items_center().text_size(12).font_medium().text_color(t.dim).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.toggle(r.id, cx))
      .child(div().min_w(0).truncate().child(r.label))
      .child(div().font_normal().child(String(r.count)))
      .child(div().flex_1())
      .when(!r.open, (el) => el.when(Boolean(r.top) && r.top !== "idle", (x) => x.child(statusMark(t, r.top, `${r.key}-top`, 12)))
        .child(svg(icon("chevron-right")).size(11).flex_none()));
  }

  // cmd-click picks spaces of a group to move them together; without groups it is a plain click.
  mark(id, cx) {
    this.marked.has(id) ? this.marked.delete(id) : this.marked.add(id);
    cx.notify();
  }

  // Right-click: the menu of every picked space, or of the one under the pointer alone.
  spaceMenu(id, cx) {
    if (!this.marked.has(id)) this.marked.clear();
    const ids = spaces().map((s) => s.id).filter((one) => this.marked.has(one));
    openOverlay({ mod: "lerdr-menu", kind: "popup", width: 230, height: 410 + 30 * (shared(GROUPS)?.list?.length ?? 0),
      props: ids.length > 1 ? { tab: "spaces", target: { ids } } : { tab: "space", target: { id } } });
    cx.notify();
  }

  spaceRow(t, r) {
    const { w, i, g, tree } = r.place;
    const from = this.pressed === null ? -1 : spaces().findIndex((s) => s.id === this.pressed);
    const branch = this.view.branch && g?.branch && g.branch.toLowerCase() !== w.name.toLowerCase() ? g.branch : "";
    const over = this.hover === r.key;
    const number = r.on ? "" : numberKey(spaceKey(w.id)); // you are there already
    return this.hovers(h_flex().id(r.key).relative().h(ROWS.space).pl(tree ? 20 : 8).pr(8).gap(8).items_center().rounded(7).cursor_pointer(), r.key, ROWS.space, t, r.on)
      .when(r.on && !this.spot, (el) => el.bg(t.pick))
      .child(div().id(`marked-${w.id}`).absolute().top(0).left(0).right(0).h(ROWS.space).rounded(7).bg(alpha(t.accent, "33"))
        .opacity(this.marked.has(w.id) ? 1 : 0).transition("opacity", { duration: 120, easing: "ease-out" }))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent).when(from < i, (x) => x.bottom(0)).when(from > i, (x) => x.top(0))))
      .on_mouse_down("left", (e, cx) => {
        if (e.modifiers?.platform && shared(GROUPS)?.list?.length) return this.mark(w.id, cx);
        this.marked.clear();
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find((s) => s.id === this.pressed);
        const at = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== at) { this.over = at; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const source = this.pressed, target = this.over;
        this.pressed = null;
        this.over = null;
        if (source !== null && target === w.id && source !== w.id) {
          const index = spaces().findIndex((s) => s.id === w.id);
          if (index !== -1) run("space.move", { id: source, index: index + 1 });
        } else if (source === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => this.spaceMenu(w.id, cx))
      .when(Boolean(g), (el) => el.tooltip([g.name, g.branch].filter(Boolean).join(" · ")))
      .child(tree ? svg(icon("branch")).size(13).flex_none().text_color(t.dim) : spaceMark(t, w))
      .child(div().flex_initial().min_w(40).truncate().font_medium().text_color(t.foreground).child(spaceLabel(w.name)))
      .child(h_flex().flex_1().min_w(0).gap(5).items_center().text_size(12).text_color(t.dim)
        .when(Boolean(branch), (el) => el.child(div().min_w(0).truncate().child(branch)))
        .when(g?.ahead > 0, (el) => el.child(div().flex_none().child(`↑${g.ahead}`)))
        .when(g?.behind > 0, (el) => el.child(div().flex_none().child(`↓${g.behind}`))))
      .when(r.count > 0 && !r.open, (el) => el.when(Boolean(r.top), (x) => x.child(statusMark(t, r.top, `${r.key}-top`, 12))))
      .when(r.count > 0 && (over || !r.open), (el) => el.child(this.chevron(t, `fold-${w.id}`, r.open, (cx) => this.toggle(w.id, cx))))
      .when(Boolean(number), (el) => el.child(keyCap(t, number)));
  }

  agentRow(t, r) {
    const a = r.agent;
    const over = this.hover === r.key;
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const side = [r.where ? a.space_name : null, machine].filter(Boolean).join(" · ") || (a.since ? duration(Date.now() - a.since) : "");
    const helpers = r.helpers.length, open = !this.folded.has(a.address);
    const kidTop = open ? null : topStatus(r.helpers.map((h) => h.t.status));
    // Finished and not looked at yet reads like unread mail; once looked at it is idle.
    const fresh = a.status === "done" && !a.focused, needs = a.status === "blocked";
    return this.hovers(h_flex().id(r.key).relative().h(ROWS.agent).px(8).gap(8).items_center().rounded(7).cursor_pointer(), r.key, ROWS.agent, t, r.on)
      .when(r.on && !this.spot, (el) => el.bg(t.pick))
      .when(this.lit.has(a.address), (el) => el.child(div().id(`lit-${a.address}`).absolute().top(0).left(0).right(0).h(ROWS.agent).rounded(7)
        .bg(alpha(t.done, "47")).opacity(this.lit.get(a.address)).transition("opacity", { duration: 1000, easing: "ease-out" })))
      .on_click(() => { this.marked.clear(); run("pane.focus", { pane: a.pane }); })
      .on_mouse_down("right", () => openOverlay({ mod: "lerdr-menu", kind: "popup", width: 230, height: 380, props: { tab: "tab", target: { id: a.tab, space: a.space } } }))
      .tooltip([this.labels.get(a.address), a.program?.name].filter(Boolean).join(" · "))
      .child(statusMark(t, a.status, `mark-${a.address}`))
      .child(div().flex_1().min_w(0).truncate().text_color(r.on || fresh || needs || over ? t.foreground : t.muted)
        .when(fresh, (el) => el.font_semibold()).when(needs, (el) => el.font_medium()).child(this.labels.get(a.address)))
      .when(helpers > 0, (el) => el.child(h_flex().flex_none().items_center().text_size(12).text_color(t[kidTop] ?? t.dim)
        .when(!open, (x) => x.child(String(helpers)))
        .child(this.chevron(t, `fold-${a.address}`, open, (cx) => this.toggle(a.address, cx)))))
      .when(over || a.pinned && r.where, (el) => el.child(div().id(`pin-${a.address}`).size(18).flex_none().flex().items_center().justify_center().rounded(5)
        .text_color(t.dim).cursor_pointer().opacity(over ? 1 : 0).hover((s) => s.bg(t.pick).text_color(t.foreground))
        .tooltip(a.pinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !a.pinned });
          this.hover = null; // the row moves away from under the pointer, and no hover-out comes
          cx.notify();
        })
        .child(svg(icon(a.pinned ? "pin-off" : "pin")).size(12))))
      .when(!over && Boolean(side), (el) => el.child(div().flex_none().max_w(90).truncate().text_size(12).text_color(t.dim).child(side)));
  }

  helperRow(t, r) {
    const k = r.helper.t;
    const paned = this.listed.has(k.address);
    const status = paned ? this.listed.get(k.address) : k.status === "done" ? "idle" : k.status;
    const on = k.address === focused()?.terminal;
    return h_flex().id(r.key).h(ROWS.helper).pl(15).pr(8).items_center().rounded(7).cursor_pointer().text_size(12.5)
      .when(on, (el) => el.bg(t.pick)).hover((s) => s.bg(t.point))
      .on_click(() => (paned ? run("pane.focus", { terminal: k.address }) : peekAt(k.address, k.name)))
      .children(r.helper.lines.map((l) => div().self_start().w(9).h(13).mr(5).flex_none()
        .when(Boolean(l), (el) => el.border_l(1).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1).rounded_bl(5))))
      .child(statusMark(t, status, `mark-${k.address}`, 12))
      .child(div().flex_1().min_w(0).ml(8).truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address));
  }

  askRow(t, r) {
    return div().w_full().pl(30).pr(8).pt(1).pb(8).child(this.asks.body(t, r.agent));
  }

  machineRow(t, r) {
    const m = r.name, refs = this.refs, repair = refs.reconnecting[m], machine = r.machine;
    const state = (machine?.state ?? "asleep").replace(/_/g, " ");
    return h_flex().id(r.key).h(ROWS.machine).px(8).gap(8).items_center().rounded(7).text_size(12).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.point)).on_click((_e, cx) => { refs.toggleMachine(m); cx.notify(); })
      .child(h_flex().w(14).flex_none().justify_center().child(svg(icon(m ? "server" : "monitor")).size(13)))
      .child(div().flex_1().min_w(0).truncate().font_medium().child(m ?? "This computer"))
      .when(machine?.keeps_running_after_logout === false, (el) => el.child(div().id(`logout-${m}`).flex_none().text_color(t.blocked)
        .tooltip("Agents stop when you disconnect. Click for the fix.")
        .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
      .when(!r.connected && !r.rebuilt && !r.login, (el) => el.child(div().flex_none().child(state)))
      .when(r.rebuilt, (el) => el.child(div().id(`connect-${m}`).flex_none().text_color(repair?.error ? t.blocked : t.foreground)
        .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
        .on_click((_e, cx) => { cx.stop_propagation(); refs.reconnect(machine, cx); })
        .child(repair?.busy ? "Connecting…" : repair?.error ? "Try again" : "Connect")))
      .when(r.connected, (el) => el.child(div().id(`machine-add-${m}`).size(18).flex_none().flex().items_center().justify_center().rounded(5)
        .hover((s) => s.bg(t.pick).text_color(t.foreground)).tooltip(`New space on ${m ?? "this computer"}`)
        .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child(svg(icon("plus")).size(12))))
      .child(div().size(6).rounded_full().flex_none().bg(r.connected ? t.done : t.dim))
      .child(svg(icon(refs.folded.has(m) ? "chevron-right" : "chevron-down")).size(11).flex_none());
  }

  loginRow(t, r) {
    return v_flex().w_full().pl(30).pr(8).pb(8).gap(4).text_size(12)
      .child(div().text_color(t.blocked).child("Needs a login. Run:"))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(r.login).font_family("Menlo").text_size(11).text_color(t.muted).child(r.login))
        .child(div().id(`copy-${r.key}`).flex_none().px(7).h(22).flex().items_center().rounded(6).bg(t.point).text_color(t.foreground).cursor_pointer()
          .hover((s) => s.bg(t.pick)).on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(r.login); this.copied = r.login; cx.notify(); })
          .child(this.copied === r.login ? "Copied" : "Copy")));
  }

  noteRow(t, r) {
    return h_flex().id(r.key).h(ROWS.space).px(8).gap(8).items_center().rounded(7).text_color(t.dim)
      .when(Boolean(r.go), (el) => el.cursor_pointer().hover((s) => s.bg(t.point).text_color(t.foreground)).on_click(r.go)
        .child(h_flex().w(14).justify_center().child(svg(icon("plus")).size(12))))
      .child(r.text);
  }

  draw(t, r) {
    switch (r.kind) {
      case "section": return this.sectionRow(t, r);
      case "space": return this.spaceRow(t, r);
      case "agent": return this.agentRow(t, r);
      case "helper": return this.helperRow(t, r);
      case "ask": return this.askRow(t, r);
      case "machine": return this.machineRow(t, r);
      case "login": return this.loginRow(t, r);
      default: return this.noteRow(t, r);
    }
  }

  // Under a header per machine once one isn't this computer.
  placed(places, args) {
    const refs = this.refs, all = [null, ...[...new Set([...places.map((p) => p.w.machine).filter(Boolean),
      ...refs.machines.map((m) => m.name), ...Object.keys(refs.reconnecting)])].sort()];
    // In a group, a machine whose spaces are all in other groups is left out.
    const names = args.group ? all.filter((m) => places.some((p) => (p.w.machine ?? null) === m) || !spaces().some((s) => (s.machine ?? null) === m)) : all;
    if (!names.length) return [];
    const loading = (m) => {
      const known = machines().find((k) => k.name === m)?.layout;
      return known === "loading" || (!known && refs.machines.some((k) => k.name === m && k.state === "connected"))
        || spaces().some((s) => (s.machine ?? null) === m && !refs.shown.has(s.id));
    };
    const wait = (m) => ({ key: `loading-${m ?? "local"}`, kind: "note", height: ROWS.space, gap: 0, text: "Loading…" });
    if (names.length === 1 && names[0] === null) return places.length || !loading(null) ? spaceRows({ ...args, places }) : [wait(null)];
    return names.flatMap((m, n) => {
      const machine = refs.machines.find((k) => k.name === m) ?? refs.reconnecting[m]?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = refs.rebuilt(machine) || Boolean(refs.reconnecting[m]);
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const hidden = refs.folded.has(m) || rebuilt;
      const head = { key: `machine-${m ?? "local"}`, kind: "machine", height: ROWS.machine, gap: n ? 12 : 0, name: m, machine, connected, rebuilt, login };
      const mine = places.filter((p) => (p.w.machine ?? null) === m);
      const under = mine.length ? spaceRows({ ...args, places: mine }) : loading(m) ? [wait(m)]
        : [{ key: `new-${m ?? "local"}`, kind: "note", height: ROWS.space, gap: 0, text: "New space there", go: () => run("space.new", { machine: m ?? "" }) }];
      return [head, ...(login ? [{ key: `login-${m}`, kind: "login", height: null, gap: 0, login }] : []),
        ...under.map((r) => (hidden ? { ...r, hidden: true, on: false } : r))];
    });
  }

  // Rows whose height depends on their text take what they measured last; a
  // question on its way out, or not read yet, takes none.
  size(r) {
    if (r.height !== null) return r;
    if (r.kind === "ask") {
      const now = this.asks.current(r.agent.address);
      if (!now?.ask || now.away || layoutOptions().answer_cards === false) return { ...r, height: 0 };
    }
    return { ...r, height: this.heights.get(r.key) ?? null, measured: true };
  }

  // A row's place: its slot opens from nothing, pushing the rows below it down,
  // while the row slides in from the left. Folded, it closes the same way.
  slot(t, r, entering) {
    const shut = entering || r.hidden || !r.height;
    const text = r.kind === "ask" || r.kind === "login";
    return v_flex().id(`slot-${r.key}`).w_full().flex_none().h(shut ? 0 : r.height + r.gap).overflow_hidden().transition("height", FOLD)
      .on_scroll_wheel((e, cx) => this.wheel(e, cx, true))
      .child(v_flex().id(`in-${r.key}`).w_full().flex_none().pt(r.gap).relative()
        .left(entering && !text ? -16 : 0).opacity(shut ? 0 : 1)
        .transition("left", { duration: 260, delay: 60, easing: "ease-out" })
        .transition("opacity", { duration: text ? 160 : 220, delay: shut ? 0 : 60, easing: "ease-out" })
        .when(text, (el) => el.on_size_change((size, cx) => {
          const h = Math.ceil(size.height / (settings()?.zoom || 1)) - r.gap;
          if (h > 9 && this.heights.get(r.key) !== h) { this.heights.set(r.key, h); cx.notify(); }
        }))
        .child(this.draw(t, r)));
  }

  list(t, id, raw, leaving, cx) {
    const rows = raw.map((r) => this.size(r));
    const step = arrivals(this.known[id] ?? null, rows.map((r) => r.key));
    this.known[id] = step.known;
    // A handle can't be made while drawing: a new workspace's list gets its own right after.
    const scroll = this.scrolls[id];
    if (!scroll) cx.timer.after(0, (cx) => { this.scrolls[id] ??= ScrollHandle.new(); cx.notify(); });
    // Drawn closed once, then marked settled, so GPUI animates them open natively.
    if (step.fresh.length) cx.timer.after(30, (cx) => { for (const k of step.fresh) this.known[id]?.add(k); cx.notify(); });
    const fresh = new Set(step.fresh);
    // A page on its way out keeps its selection where it was.
    this.spot = rowSpot(rows) ?? (leaving ? this.spots[id] : null) ?? null;
    this.spots[id] = this.spot;
    // Bring the selection into view when it, or its place in the list, changes.
    const on = rows.findIndex((r) => r.on && !r.hidden), at = on < 0 ? "" : `${rows[on].key} ${on}`;
    if (at && scroll && this.revealed[id] !== at) { this.revealed[id] = at; scroll.scroll_to_item(on + 1); }
    return v_flex().id(`list-${id}`).relative().flex_1().min_h(0).px(PAD).pb(12).overflow_y_scrollbar().when(Boolean(scroll), (el) => el.track_scroll(scroll))
      .on_mouse_up("left", (_e, cx) => { if (this.pressed !== null) { this.pressed = null; this.over = null; cx.notify(); } })
      .child(div().id(`pick-${id}`).absolute().left(PAD).right(PAD).rounded(7).bg(t.pick)
        .opacity(this.spot ? 1 : 0).h(this.spot?.height ?? ROWS.agent).top(this.spot?.top ?? 0).spring("top", { response: 220, damping: 0.9 }))
      .children(rows.map((r) => this.slot(t, r, fresh.has(r.key))));
  }

  // ---- one page per workspace ----

  // Two fingers sideways go to the workspace beside. The rows hear it before the
  // list they are in, which would scroll by it; the sidebar around them hears what
  // no row did, or the same event once more (`fed`).
  wheel(e, cx, row = false) {
    if (!row && this.fed) { this.fed = false; return; }
    this.fed = row;
    const { step, sideways } = swipe(this.swipe, e, Date.now());
    if (sideways) { this.fed = false; cx.stop_propagation(); }
    const id = step && stepGroup(groupsNow(), step, false);
    if (id) { goGroup(id); cx.notify(); }
  }

  // The pages stand side by side on one strip, which slides to the shown one: both
  // are there all the way, and a change halfway goes on from where the strip is.
  // At rest only the shown one is drawn. `draw(group, leaving)`: one page.
  pages(groups, draw, cx) {
    const all = groups?.list?.length ? groups.list : [null], id = groups?.at ?? null;
    const at = Math.max(0, all.findIndex((g) => g?.id === id));
    const was = all.findIndex((g) => (g?.id ?? null) === this.page);
    // The page left is gone or has moved: a new strip, already in place.
    if (was !== this.place) { this.cut++; this.passing.clear(); }
    else if (was !== at) {
      for (let i = Math.min(was, at); i <= Math.max(was, at); i++) this.passing.add(all[i].id);
      this.revealed = {};
      const trip = ++this.trip;
      cx.timer.after(PAGE_MS, (cx) => { if (trip === this.trip) { this.passing.clear(); cx.notify(); } });
    }
    this.page = id;
    this.place = at;
    const wide = shared("merdr.sidebar.slide") || sidebarWidth();
    return div().id("pages").relative().flex_1().min_h(0).w_full().overflow_hidden()
      .child(div().id(`strip-${this.cut}-${narrow()}`).absolute().top(0).bottom(0).left(-at * wide).w(wide).spring("left", PAGE)
        .children(all.flatMap((g, i) => (i === at || this.passing.has(g?.id)
          ? [v_flex().id(`page-${g?.id ?? "all"}`).absolute().top(0).bottom(0).left(i * wide).w(wide).min_h(0).child(draw(g, i !== at))] : []))));
  }

  // ---- the rail ----

  rail(t, every, list, groups, cx) {
    const cell = (id, on, tip, go, child) => h_flex().flex_none().justify_center().child(h_flex().id(id).relative().w(32).h(26).rounded(7)
      .items_center().justify_center().cursor_pointer().when(on, (el) => el.bg(t.pick)).when(!on, (el) => el.hover((s) => s.bg(t.point)))
      .tooltip(tip).on_click(go).child(child)).on_scroll_wheel((e, cx) => this.wheel(e, cx, true));
    const page = (g) => v_flex().id("rail-list").size_full().min_h(0).gap(2).pb(12).overflow_y_scrollbar()
        .children(inGroup(g ? { ...groups, at: g.id } : groups, every).flatMap((p) => [
          cell(`rail-${p.w.id}`, p.w.active && !list.some((a) => a.focused && a.space === p.w.id), [p.w.name, shortcut(spaceKey(p.w.id))].filter(Boolean).join("  "), () => run("space.select", { id: p.w.id }), spaceMark(t, p.w)),
          ...list.filter((a) => a.space === p.w.id && (this.view.idle || a.status !== "idle" || a.focused))
            .map((a) => cell(`rail-${a.address}`, a.focused, this.labels.get(a.address), () => run("pane.focus", { pane: a.pane }), statusMark(t, a.status, `rail-mark-${a.address}`))),
        ]));
    return v_flex().id("rail").size_full().min_h(0).gap(2).overflow_hidden().on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .child(this.tops(t, true))
      .child(div().flex_none().h(1).mx(24).my(8).bg(t.edge))
      .child(this.pages(groups, page, cx))
      .child(this.groupBar(t, groups, true));
  }

  // Every space keeps a color of its own, the least used one when it is new.
  colors() {
    const all = shared("space.colors") ?? {}, sp = spaces(), ids = new Set(sp.map((p) => p.id));
    const kept = Object.fromEntries(Object.entries(all).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(all).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[p.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
  }

  render(cx) {
    const t = look(), p = props() ?? {};
    if (p.display) return this.displayMenu(t);
    if (p.add) return this.addMenu(t);
    if (p.group) return this.form.body(t);
    if (p.head) return this.head(t);
    this.view = viewOf();
    this.colors();
    const all = agents(), live = terminals().filter((x) => x.state === "live");
    this.asks.sync(all.filter((a) => a.status === "blocked"), cx);
    this.finishes(all, cx);
    this.listed = new Map(all.map((a) => [a.address, a.status]));
    // An agent's helpers, depth first, each with the tree lines in front of it.
    const kids = (address, lead = []) => {
      const mine = live.filter((k) => k.parent === address);
      return mine.flatMap((k, i) => {
        const last = i === mine.length - 1;
        return [{ t: k, lines: [...lead, last ? "└" : "├"] }, ...kids(k.address, [...lead, last ? "" : "│"])];
      });
    };
    // A helper with a pane is in agents() too: its parent's tree shows it, unless it is pinned.
    const nested = new Set(all.flatMap((a) => kids(a.address).map((k) => k.t.address)));
    const list = all.filter((a) => a.pinned || !nested.has(a.address));
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const per = {}, said = {};
    for (const a of list) per[a.tab] = (per[a.tab] ?? 0) + 1;
    const plain = new Map(list.map((a) => [a.address, agentLabel(a, tabs.get(a.tab), per[a.tab] > 1)]));
    for (const a of list) { const k = `${a.space} ${plain.get(a.address)}`; said[k] = (said[k] ?? 0) + 1; }
    // Two that read the same in one space say their tab too.
    this.labels = new Map(list.map((a) => [a.address, said[`${a.space} ${plain.get(a.address)}`] > 1 ? `${plain.get(a.address)} · ${a.tab_index}` : plain.get(a.address)]));

    const every = this.refs.ordered();
    const groups = groupsNow(), group = groups?.at ?? null;
    const places = inGroup(groups, every); // of the group shown
    // Picked spaces that moved, closed or are out of sight are no longer picked.
    for (const id of [...this.marked]) if (!group || !places.some((p) => p.w.id === id)) this.marked.delete(id);
    if (narrow()) {
      setAgentOrder(every.flatMap((s) => list.filter((a) => a.space === s.w.id)).map((a) => a.address));
      return this.rail(t, every, list, groups, cx);
    }
    const separate = this.view.mode === "separate";
    const build = (places, list, group) => {
      const args = { agents: list, kids, folded: this.folded, idle: this.view.idle, group };
      return {
        top: separate ? this.placed(places, { ...args, agents: [] }) : [...pinnedRows(args), ...this.placed(places, args)],
        bottom: separate ? agentRows({ ...args, sort: this.view.sort, since: (a) => a.since ?? 0 }) : [],
      };
    };
    // The next and previous agent keys go through every group.
    const whole = build(every, list, null);
    setAgentOrder([...whole.top, ...whole.bottom].filter((r) => r.kind === "agent").map((r) => r.agent.address));
    const page = (g, leaving) => {
      const id = g?.id ?? "all", here = g ? inGroup({ ...groups, at: g.id }, every) : every;
      const mine = g ? list.filter((a) => a.pinned || groupOf(groups, a.space) === g.id) : list;
      const { top, bottom } = g ? build(here, mine, g.id) : whole;
      if (g && !here.length) top.push(
        { key: "group-empty", kind: "note", height: ROWS.space, gap: 0, text: "No spaces in this workspace yet" },
        { key: "group-new", kind: "note", height: ROWS.space, gap: 0, text: "New space", go: () => run("space.new") });
      return v_flex().size_full().min_h(0)
        .child(this.heading(t, g))
        .child(this.list(t, `spaces-${id}`, top, leaving, cx))
        .when(separate, (el) => el.child(div().flex_none().h(1).bg(t.edge))
          .child(mine.length ? this.list(t, `agents-${id}`, bottom, leaving, cx)
            : v_flex().flex_1().px(PAD + 8).pt(12).text_size(12).text_color(t.dim).child("Agents show up here when they report what they are doing.")));
    };
    return ride(v_flex().id("sidebar").min_h(0).text_size(13).overflow_hidden()
      .on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .child(this.tops(t, false))
      .child(this.pages(groups, page, cx))
      .child(this.groupBar(t, groups, false)));
  }
}
