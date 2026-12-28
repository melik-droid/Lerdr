// lerdr's top row, over the terminals: the shown space's tabs, then Changes and
// Files, other mods' buttons, the editor, past sessions, notes and Settings. The
// layout makes it a place to drag the window by; its own controls stop the press.
// It also moves the sidebar and the side panel, keeps the Dock badge and the
// alert sound, and brings Lerdr up to date.
//
// Tabs from Herdr's tabs mod and the panel handling from its toolbar (Apache-2.0).

import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, agents, run, openOverlay, shared, setShared, layout, settings, updates, nextCommand, layoutOptions, exec, appHome, watchFolder, readTextFile, writeTextFile, checking, setBadge, notify, window } from "herdr";
import { stackTop, tabBeside, arrivals, slideWidth, attention, modButtons, panelBlocks, agentLabel, tabAgents, tabLabel, recentAgents } from "./model.js";
import { opens, under } from "./menus.js";
import { look, icon, iconButton, keyCap, find, SIDEBAR, sidebarWidth, lightsWidth, statusMark, spaceMark, spaceLabel, diffMark, stop, groupsNow, goGroup } from "./look.js";
import { stepGroup, nthSpace } from "./groups.js";
import { readDiff } from "./git.js";
import { withSound } from "./sounds.js";
import { updateDue, updateAnswer } from "./update.js";
import { numberKey } from "./sheet.js";

// ctrl-1 to ctrl-9 (keys.json): the nth space the sidebar lists.
const NTH = ["space-1", "space-2", "space-3", "space-4", "space-5", "space-6", "space-7", "space-8", "space-9"];

const KEY = 26; // the "⌘1" at the end of a tab
const SIDEBAR_MS = 260;
const PANEL_MS = 220;
const PANEL = 368, PANEL_MIN = 280;
const TAB = 28;
const NAME_MS = 200; // a tab growing or shrinking to a new name
const MOVE_MS = 450; // the selection going from one tab to another, settled
const RAIL = 48; // where there are no window buttons to make room for

export default class Bar extends View {
  init(_props, cx) {
    this.pressed = null;
    this.known = null; // tabs seen settled, for the entrance of new ones
    this.lastSlide = null; // where the selection last sat
    this.scroll = ScrollHandle.new();
    this.lastIn = {}; // tab id -> the agent last used in it, for a split's name
    this.widths = {}; // tab id -> measured width, for the sliding selection
    this.names = {}; // tab id -> its name's own width, which the box around it (boxes) slides to
    this.boxes = {};
    this.renamed = 0; // when a name last took another width
    this.moves = 0; // counts the selection's moves between tabs
    this.movingTo = null; // the tab it is on its way to
    this.hoverTab = null;
    this.barH = 0;
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.moving = {}; // "sidebar" | "panel" -> { turn, opening, full } while it slides
    this.full = {}; // their widths when open
    this.buttons = []; // what installed mods declare (see scanMods)
    this.diff = null;
    this.diffKey = null;
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    if (checking()) return;
    // cmd-b (keys.json, layout:lerdr).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "sidebar") this.toggleSidebar(cx);
        else if (c === "inbox") {
          // A peek has the keyboard (a terminal that is no pane's): the key closes it.
          const at = focused();
          if (at?.terminal && !at.pane) run("overlay.close");
          else run("mod.open", { name: "lerdr-inbox" });
        }
        else if (NTH.includes(c)) {
          const id = nthSpace(groupsNow(), spaces().map((s) => s.id), NTH.indexOf(c) + 1);
          if (id) run("space.select", { id });
        }
        else if (c === "next-group" || c === "prev-group") {
          // They stop at the last and the first group. Without another group the
          // keys keep Herdr's meaning: the split beside.
          const next = c === "next-group", groups = groupsNow(), id = stepGroup(groups, next ? 1 : -1);
          if (id) goGroup(id);
          else if (!(groups?.list?.length > 1)) run("pane.go", { direction: next ? "right" : "left" });
        }
        else if (c === "update") this.update(true, cx);
        // Go to's "Show changes" and "Show files", once the tab it went to is the shown one.
        else if (c === "changes" || c === "files") cx.timer.after(250, (cx) => { this.pending = null; this.showPanel(c, cx); });
        cx.notify();
      }
    });
    this.watchMods(cx);
    cx.timer.every(1000, (cx) => this.checkDiff(cx));
    cx.timer.every(300000, (cx) => this.update(false, cx));
    // The agents in the order they were last looked at, for the switcher
    // (ctrl-tab): shared "merdr.recentAgents", newest first. Kept here: the sidebar can be hidden.
    cx.timer.every(600, () => {
      const list = agents();
      const now = list.find((a) => a.focused)?.address;
      const prev = shared("merdr.recentAgents") ?? [];
      if (!now || prev[0] === now) return;
      setShared("merdr.recentAgents", recentAgents(prev, now, list.map((a) => a.address)));
    });
  }

  // ---- the sidebar and the side panel, sliding ----

  // The node's column narrows to nothing (and back) a frame at a time, so the
  // terminals grow into its place as it goes. A press while it moves turns it
  // round where it is. `to`: null hides it at the end.
  slide(id, { from, to, full, ms, done }, cx) {
    const turn = (this.moving[id]?.turn ?? 0) + 1;
    this.moving[id] = { turn, opening: to === full, full };
    const start = Date.now();
    const frame = (cx) => {
      if (this.moving[id]?.turn !== turn) return;
      const p = (Date.now() - start) / ms;
      run("layout.resize", { id, px: Math.max(1, slideWidth(from, to ?? 1, p)) });
      if (p < 1) return cx.timer.after(16, frame);
      if (to === null) {
        run("layout.hide", { id });
        run("layout.resize", { id, px: full }); // its width for next time
      }
      delete this.moving[id];
      done?.();
    };
    cx.timer.after(16, frame);
  }

  railWidth() {
    return Math.max(RAIL, Math.ceil(lightsWidth()));
  }

  // The list keeps its width and rides the column's right edge meanwhile (shared
  // "merdr.sidebar.slide"). Settings > Look > Sidebar button on Fold to rail:
  // it stops at the rail instead of leaving.
  toggleSidebar(cx) {
    const node = find(layout(), "sidebar");
    if (!node) return;
    const now = this.moving.sidebar, px = node.size?.px ?? SIDEBAR, hidden = Boolean(node.hidden);
    if (!now && px >= 160) this.full.sidebar = px;
    const full = now?.full ?? this.full.sidebar ?? SIDEBAR;
    const open = hidden || (now ? !now.opening : px < 160);
    const rail = layoutOptions().sidebar_button === "rail";
    setShared("merdr.sidebar.slide", full);
    if (hidden) {
      run("layout.resize", { id: "sidebar", px: 1 });
      run("layout.show", { id: "sidebar" });
    }
    this.slide("sidebar", { from: hidden ? 1 : px, to: open ? full : rail ? this.railWidth() : null, full, ms: SIDEBAR_MS,
      done: () => setShared("merdr.sidebar.slide", null) }, cx);
  }

  // Files, Changes and other mods' panels share the column on the right: `child`
  // shows that one, null closes it.
  showPanel(child, cx) {
    const node = find(layout(), "panel");
    if (!node) return;
    const now = this.moving.panel, px = node.size?.px ?? PANEL, hidden = Boolean(node.hidden);
    if (!now && px >= PANEL_MIN) this.full.panel = px;
    const full = now?.full ?? this.full.panel ?? PANEL;
    if (child) run("layout.select", { stack: "panel-body", child });
    if (child && !hidden && (!now || now.opening)) return;
    if (!child && (hidden || (now && !now.opening))) return;
    if (hidden) {
      run("layout.resize", { id: "panel", px: 1 });
      run("layout.show", { id: "panel" });
    }
    this.slide("panel", { from: hidden ? 1 : px, to: child ? full : null, full, ms: PANEL_MS }, cx);
  }

  // A slide cut short (a reload, a drag to the edge) must not leave one thin.
  heal(cx) {
    const thin = (id, min) => { const n = find(layout(), id); return n && !n.hidden && !this.moving[id] && n.size?.px < min; };
    const side = thin("sidebar", 44) || (!this.moving.sidebar && shared("merdr.sidebar.slide")), panel = thin("panel", PANEL_MIN);
    if (this.healing || (!side && !panel)) return;
    this.healing = true;
    cx.timer.after(400, () => {
      this.healing = false;
      if (thin("sidebar", 44) || (!this.moving.sidebar && shared("merdr.sidebar.slide"))) {
        run("layout.resize", { id: "sidebar", px: shared("merdr.sidebar.slide") || SIDEBAR });
        setShared("merdr.sidebar.slide", null);
      }
      if (thin("panel", PANEL_MIN)) run("layout.resize", { id: "panel", px: this.full.panel ?? PANEL });
    });
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, enabled) {
    const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
    if (!space || !panel || this.moving.panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id;
      this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); } else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // ---- how much the folder in front has changed ----

  // Read again when the folder changes, when an agent's turn or a command there
  // ends, when the window comes to the front, and once a minute; never more than
  // once in 5 seconds.
  checkDiff(cx) {
    const w = window(), space = spaces().find((s) => s.active);
    if (!space || w?.visible === false) return;
    const f = focused(), ps = panes(), tabs = new Set(space.tabs.map((x) => x.id));
    const cwd = (f?.space === space.id && f.cwd) || ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder;
    const key = JSON.stringify([space.machine ?? null, cwd]);
    const busy = ps.filter((p) => p.terminal && tabs.has(p.tab) && (p.status === "working" || !(p.program?.shell || p.program?.agent))).length;
    const now = Date.now(), moved = key !== this.diffKey;
    if (moved || busy < (this.busy ?? 0) || (w?.active && !this.wasActive) || (w?.active && now - (this.diffAt ?? 0) > 60000)) this.diffDue = true;
    this.busy = busy;
    this.wasActive = Boolean(w?.active);
    if (moved) { this.diffKey = key; this.diff = null; cx.notify(); }
    if (!this.diffDue || this.reading || (!moved && now - (this.diffAt ?? 0) < 5000)) return;
    this.diffDue = false;
    this.reading = true;
    this.diffAt = now;
    cx.spawn(async (cx) => {
      const d = await readDiff(cwd, space.machine);
      this.reading = false;
      if (this.diffKey === key) this.diff = d;
      else this.diffDue = true;
      cx.notify();
    });
  }

  // ---- other mods' buttons ----

  // A button for every installed mod whose mod.json declares one, as in the "Mod
  // buttons" layout: { "button": { "label", "icon"?, "opens"?: "panel" | "tab",
  // "order"? } }. A panel button gets a "panel-<mod>" block in the side panel.
  async scanMods(cx) {
    const script = 'for f in "$1"/*/mod.json; do [ -f "$f" ] || continue; d=${f%/mod.json}; '
      + 'printf "%s\\t" "${d##*/}"; tr -d "\\n\\r" < "$f"; printf "\\n"; done; exit 0';
    const r = await exec("sh", ["-c", script, "sh", `${appHome()}/mods`]).catch(() => null);
    if (!r || r.code !== 0) return;
    this.buttons = modButtons(r.stdout);
    const next = panelBlocks(layout(), this.buttons);
    if (next) run("layout.set", { layout: next });
    cx.notify();
  }

  watchMods(cx) {
    const dir = `${appHome()}/mods`;
    cx.spawn(async (cx) => {
      await this.scanMods(cx);
      for (;;) {
        const changed = await watchFolder(dir);
        if (!changed.some((p) => p === dir || /^[^/]+(\/(mod\.json|main\.js))?$/.test(p.slice(dir.length + 1)))) continue;
        await new Promise((done) => cx.timer.after(500, done));
        await this.scanMods(cx);
      }
    });
  }

  // A count a mod puts on its button: shared "mod-badges" { <mod>: n | { <space id>: n } }.
  modCount(mod, space) {
    const raw = (shared("mod-badges") ?? {})[mod];
    const n = typeof raw === "number" ? raw : Number(raw?.[space?.id] ?? 0);
    return n > 0 ? n : 0;
  }

  // ---- tabs ----

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe switches one tab, a longer one keeps
  // going a tab per 60 px, at most one every 100 ms so each shows. It stops at the
  // first and the last tab, where Herdr's tab.prev and tab.next go round.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) this.stepTab(e.delta_lines.y > 0 ? -1 : 1);
      return;
    }
    const s = this.swipe, now = Date.now();
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    if (Math.abs(s.acc) < (s.steps ? 60 : 20) || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * (s.steps ? 60 : 20);
    s.steps++;
    s.last = now;
    this.stepTab(e.delta.y > 0 ? -1 : 1);
  }

  stepTab(by) {
    const id = tabBeside(spaces().find((s) => s.active)?.tabs, by);
    if (id) run("tab.select", { id });
  }

  // How wide a tab is once its name's box has slid to where it is going.
  wide(id) {
    const width = this.widths[id], box = this.boxes[id];
    return width && box && this.names[id] ? width - box + this.names[id] : width;
  }

  tabs(t, space, cx) {
    const shown = space?.tabs ?? [];
    const active = shown.findIndex((tab) => tab.active);
    // The tabs that just appeared, in any space, are drawn aside once, then
    // marked settled, so GPUI slides them in natively.
    const step = arrivals(this.known, spaces().flatMap((s) => s.tabs.map((tab) => tab.id)));
    this.known = step.known;
    if (step.fresh.length) cx.timer.after(30, (cx) => { for (const id of step.fresh) this.known?.add(id); cx.notify(); });
    const fresh = new Set(step.fresh);
    // One selection slides to the active tab: its place is the measured widths of
    // the tabs before it. One not measured yet (just opened) has no place, so the
    // selection waits where it was and springs over once it is known.
    const measured = active >= 0 ? stackTop(shown.map((c) => this.wide(c.id)), active, 2) : null;
    const slide = measured ?? (active >= 0 && fresh.size ? this.lastSlide : null);
    if (measured) this.lastSlide = measured;
    const at = active + (slide ? 1 : 0); // the selection is the first child
    if (shown[active]?.id !== this.selected || active !== this.selectedIndex) {
      // Only on its way is the selection drawn by itself. At rest the tab has it as its
      // own ground, so the two are one when the tab grows or shrinks with its name.
      if (this.selected && slide) {
        const move = ++this.moves;
        this.movingTo = shown[active]?.id ?? null;
        cx.timer.after(MOVE_MS, (cx) => { if (move === this.moves) { this.movingTo = null; cx.notify(); } });
      }
      this.selected = shown[active]?.id;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(at);
    }
    const all = agents(), ps = panes();
    const item = (c, i) => {
      const mine = all.filter((a) => a.tab === c.id);
      const { lead, icons, more } = tabAgents(mine, this.lastIn[c.id]);
      if (lead?.focused) this.lastIn[c.id] = lead.address;
      const many = mine.length > 1;
      const program = (lead ?? ps.find((p) => p.tab === c.id && p.program?.agent) ?? ps.find((p) => p.tab === c.id))?.program;
      const programIcon = (p) => (p.tint ? svg(p.icon).size(14).flex_none().text_color(t.muted) : image(p.icon).size(14).flex_none());
      const name = lead ? tabLabel(c, mine, lead) : c.named ? c.name : program?.name ?? "Terminal";
      const entering = fresh.has(c.id);
      const number = numberKey(`tab.select:${i + 1}`);
      return h_flex().id(`tab-${c.id}`).relative().h(TAB).px(10).gap(7).rounded(7).items_center().flex_none().text_size(13).cursor_pointer()
        .on_size_change((size, cx) => {
          // Sizes arrive in screen px; positions are layout px, which the app's zoom scales.
          const width = size.width / (settings()?.zoom || 1), changed = this.widths[c.id] !== width;
          this.widths[c.id] = width;
          if (i <= active) this.scroll.scroll_to_item(at);
          if (changed || i <= active) cx.notify();
        })
        .left(entering ? -18 : 0).opacity(entering ? 0 : 1)
        .transition("left", { duration: 260, easing: "ease-out" }).transition("opacity", { duration: 260, easing: "ease-out" })
        .when(c.active && !(slide && this.movingTo === c.id), (el) => el.bg(t.pick))
        .text_color(c.active ? t.foreground : t.muted)
        .child(div().id(`tab-hover-${c.id}`).absolute().top(0).left(0).right(0).h(TAB).rounded(7).bg(t.point)
          .opacity(this.hoverTab === c.id && !c.active ? 1 : 0).transition("opacity", { duration: 120, easing: "ease-out" }))
        .on_hover((h, cx) => {
          if (h) this.hoverTab = c.id;
          else if (this.hoverTab === c.id) this.hoverTab = null;
          cx.notify();
        })
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed;
          this.pressed = null;
          if (from !== null && from !== i && shown[from]) run("tab.move", { id: shown[from].id, index: i + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "lerdr-menu", kind: "popup", width: 230, height: 380, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(!many && Boolean(program?.icon), (el) => el.child(programIcon(program)))
        // A split's agents, in its order; the one the tab goes by stands out.
        .when(many, (el) => el.tooltip(mine.map((a) => agentLabel(a, c, true)).join("  ·  "))
          .child(h_flex().flex_none().gap(4).items_center()
            .children(icons.filter((a) => a.program?.icon).map((a) => div().id(`tab-agent-${a.address}`).flex_none()
              .opacity(a === lead ? 1 : 0.45).transition("opacity", { duration: 160, easing: "ease-out" }).child(programIcon(a.program))))
            .when(more > 0, (x) => x.child(div().text_size(11).text_color(t.dim).child(`+${more}`)))))
        // The name is as wide as it is; the box around it slides there, and the rest of the row with it.
        .child(h_flex().id(`tab-box-${c.id}`).flex_none().overflow_hidden()
          .when(this.names[c.id] > 0, (el) => el.w(this.names[c.id]).transition("width", { duration: NAME_MS, easing: "ease-out" }))
          .on_size_change((size) => { this.boxes[c.id] = size.width / (settings()?.zoom || 1); })
          .child(div().id(`tab-name-${c.id}`).flex_none().max_w(180).truncate().when(c.active, (el) => el.font_medium())
            .on_size_change((size, cx) => {
              const width = size.width / (settings()?.zoom || 1);
              if (this.names[c.id] === width) return;
              if (this.names[c.id]) this.renamed = Date.now();
              this.names[c.id] = width;
              cx.notify();
            })
            .child(c.zoomed ? `${name} · zoomed` : name)))
        .when(["working", "blocked", "done"].includes(c.status), (el) => el.child(statusMark(t, c.status, `tab-mark-${c.id}`, 12)))
        // The shown tab has its x where the others have their key, equally wide.
        .when(Boolean(number) && !c.active, (el) => el.child(keyCap(t, number).min_w(KEY)))
        .when(c.active, (el) => el.child(h_flex().flex_none().justify_end().when(Boolean(number), (x) => x.w(KEY)).when(!number, (x) => x.mr(-4)).child(div().id(`close-${c.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(4)
          .text_color(t.dim).hover((s) => s.bg(t.pick).text_color(t.foreground)).on_mouse_down("left", stop).on_mouse_up("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg(icon("x")).size(11)))));
    };
    // As wide as its tabs, so the + stays beside the last one; less when they don't fit.
    const total = shown.reduce((sum, c) => sum + (this.wide(c.id) ?? 120) + 2, 0);
    const renaming = Date.now() - this.renamed < NAME_MS;
    return h_flex().id("tab-scroll").relative().flex_initial().w(total).transition("width", { duration: renaming ? NAME_MS : 1, easing: "ease-out" }).min_w(60).h_full().items_center().gap(2).overflow_x_scrollbar().track_scroll(this.scroll)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel((e) => this.wheel(e))
      .on_size_change((size, cx) => { this.barH = size.height / (settings()?.zoom || 1); if (active >= 0) this.scroll.scroll_to_item(at); cx.notify(); })
      .when(Boolean(slide), (el) => el.child(div().id("tab-slide").opacity(this.movingTo ? 1 : 0).absolute().top(Math.max(0, (this.barH - TAB) / 2)).h(TAB).rounded(7).bg(t.pick)
        .left(slide.top).w(slide.height).spring("left", { response: 220, damping: 0.9 }).spring("width", { response: 220, damping: 0.9 })))
      .children(shown.map(item));
  }

  // ---- the buttons ----

  textButton(t, id, label, on, action) {
    return h_flex().id(id).h(TAB).px(9).gap(7).flex_none().items_center().rounded(7).text_size(13).cursor_pointer()
      .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.pick)).when(!on, (el) => el.hover((s) => s.bg(t.point).text_color(t.foreground)))
      .on_mouse_down("left", stop).on_click(action).child(label);
  }

  panelButton(t, child, label, more) {
    const root = layout(), panel = find(root, "panel"), now = this.moving.panel;
    const on = Boolean(panel) && !panel.hidden && (!now || now.opening) && find(root, "panel-body")?.active === child;
    return this.textButton(t, `panel-${child}`, label, on, (_e, cx) => this.showPanel(on ? null : child, cx)).when(Boolean(more), (el) => el.child(more));
  }

  modButton(t, b, space) {
    const n = this.modCount(b.mod, space);
    const badge = n ? div().h(15).min_w(15).px(4).rounded_full().bg(t.accent).text_color(t.accent_foreground).text_size(9.5).font_bold()
      .flex().items_center().justify_center().child(n > 99 ? "99+" : String(n)) : null;
    if (b.opens === "panel") return this.panelButton(t, `panel-${b.mod}`, b.label, badge);
    const tab = space?.tabs.find((x) => x.name === b.label);
    return this.textButton(t, `modbtn-${b.mod}`, b.label, Boolean(tab?.active), () => {
      if (tab) run("tab.select", { id: tab.id });
      else run("tab.new", { name: b.label, mod: b.mod, props: { space: space?.id } });
    }).when(Boolean(badge), (el) => el.child(badge));
  }

  // The Dock icon carries the inbox's count. Settings › Look › Inbox count and
  // Dock badge choose what is counted.
  counts() {
    const { blocked, done } = attention(agents()), opts = layoutOptions();
    const count = opts.bell_counts === "needs" ? blocked.length : blocked.length + done.length;
    const dockCount = opts.dock_badge === "off" ? 0 : opts.dock_badge === "needs" ? blocked.length : count;
    const dock = dockCount ? (dockCount > 9 ? "9+" : String(dockCount)) : null;
    if (!checking() && this.badged !== dock) { this.badged = dock; setBadge(dock); }
    return { count, urgent: blocked.length > 0 };
  }

  // Settings › Look › Alert sound, written where Herdr reads it: once when lerdr
  // shows, and when the choice changes. Herdr may be saving the same file, so a
  // write that comes too late reads it again.
  keepSound(choice, cx) {
    if (checking() || this.sound === choice) return;
    this.sound = choice;
    const file = `${appHome()}/settings.json`;
    cx.spawn(async (cx) => {
      for (let i = 0; i < 3 && this.sound === choice; i++) {
        try {
          const text = await readTextFile(file), next = withSound(text, choice);
          if (next !== null) await writeTextFile(file, next, text);
          return;
        } catch {}
        await new Promise((done) => cx.timer.after(400, done));
      }
    });
  }

  // Settings › Look › Lerdr updates. `asked`: the person clicked the note about a
  // new version. Every window has a top row; the time kept is the same for all, so
  // one of them looks. Once installed, Herdr starts this mod again by itself.
  update(asked, cx) {
    const mode = layoutOptions().updates, now = Date.now(), at = localStorage.getItem("updateAt");
    if (mode === "off" && !asked) return;
    if (at === null) localStorage.setItem("updateAt", String(now));
    if (!asked && !updateDue(now, at === null ? null : Number(at), Boolean(window()?.active))) return;
    localStorage.setItem("updateAt", String(now));
    const install = asked || mode !== "tell";
    cx.spawn(async () => {
      const r = await exec("sh", [`${appHome()}/mods/lerdr-bar/update.sh`, install ? "install" : "look", appHome()], { timeout: 300000 }).catch(() => null);
      const { state, version, note, why } = updateAnswer(r?.stdout);
      if (state === "failed") {
        console.log(`lerdr update: ${why}`);
        if (asked) notify({ title: "Lerdr couldn't be updated", body: `Nothing was changed: ${why}`, level: "warning" });
      }
      if (!["new", "edited"].includes(state) || (!asked && localStorage.getItem("updateTold") === version)) return;
      localStorage.setItem("updateTold", version);
      if (state === "new") notify({ title: `Lerdr ${version} is out`, body: `Click to update. ${note}`.trim(), action: { name: "lerdr-bar.update" } });
      else notify({ title: `Lerdr ${version} wasn't installed`, body: "You changed Lerdr's files here." });
    });
  }

  render(cx) {
    const t = look(), opts = layoutOptions(), w = window();
    this.keepSound(opts.alert_sound, cx);
    this.heal(cx);
    groupsNow(); // the sidebar may be hidden: a new space still joins the group shown
    const space = spaces().find((s) => s.active);
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]),
      ...this.buttons.filter((b) => b.opens === "panel").map((b) => `panel-${b.mod}`)];
    this.syncPanel(space, enabled);
    const { count, urgent } = this.counts();
    // Without the sidebar beside it, the row leaves the window buttons their room
    // and takes over what the sidebar's top held.
    const side = sidebarWidth(), alone = side < 160 && !(this.moving.sidebar?.opening);
    const lead = Math.max(12, lightsWidth() - side);
    const last = shared("merdr.editor.last"), notes = Boolean(shared("merdr.notes.overlay"));
    return h_flex().size_full().min_w(0).pl(lead).pr(12).gap(2).items_center().text_size(13).text_color(t.foreground)
      .when(alone, (el) => el.child(iconButton(t, "sidebar-show", "sidebar", () => run("lerdr-bar.sidebar")).tooltip("Show sidebar"))
        .when(Boolean(space), (x) => x.child(opens(h_flex().id("space-chip").h(TAB).px(8).mr(4).gap(6).flex_none().items_center().rounded(7).cursor_pointer()
          .hover((s) => s.bg(t.point)), "lerdr-goto", () => run("mod.open", { name: "lerdr-goto" }))
          .child(spaceMark(t, space)).child(div().max_w(160).truncate().font_semibold().child(spaceLabel(space.name))))))
      .child(this.tabs(t, space, cx))
      .child(opens(iconButton(t, "tab-new", "plus", null), "lerdr-new", (button) => openOverlay({ mod: "lerdr-new", kind: "popup", at: under(button), width: 260, height: 520 })).tooltip("New tab"))
      .child(div().flex_1().min_w(24))
      .when(enabled.includes("changes"), (el) => el.child(this.panelButton(t, "changes", "Changes", diffMark(t, this.diff))))
      .when(enabled.includes("files"), (el) => el.child(this.panelButton(t, "files", "Files")))
      .when(opts.mod_buttons !== false, (el) => el.children(this.buttons.map((b) => this.modButton(t, b, space))))
      .when(opts.editor_button !== false, (el) => el.child(opens(iconButton(t, "open-editor", "code", null), "lerdr-open", () => run("mod.open", { name: "lerdr-open" }))
        .tooltip(last?.name ? `Open in ${last.name}… (cmd-shift-o)` : "Open folder in an editor (cmd-shift-o)")))
      .when(opts.sessions_button !== false, (el) => el.child(opens(iconButton(t, "claude-sessions", "history", null), "lerdr-sessions", () => run("mod.open", { name: "lerdr-sessions" }))
        .tooltip("Claude sessions (cmd-shift-h)")))
      .when(opts.notes_button !== false, (el) => el.child(iconButton(t, "notes", "notes", () => run("lerdr-status.notes"))
        .when(notes, (x) => x.bg(t.pick).text_color(t.foreground)).tooltip(notes ? "Hide notes (cmd-shift-n)" : "Notes (cmd-shift-n)")))
      .when(alone, (el) => el.child(opens(iconButton(t, "inbox", "inbox", null), "lerdr-inbox", () => run("mod.open", { name: "lerdr-inbox" })).relative().tooltip("Inbox")
        .when(count > 0, (x) => x.child(div().absolute().top(1).right(0).min_w(14).h(14).px(3).rounded_full().bg(urgent ? t.blocked : t.muted).text_color(t.surface)
          .text_size(9.5).font_bold().flex().items_center().justify_center().child(count > 9 ? "9+" : String(count))))))
      .child(iconButton(t, "settings", "settings", () => run("app.settings")).relative().tooltip("Settings")
        .when(Boolean(updates().app.ready), (el) => el.child(div().absolute().top(4).right(4).size(6).rounded_full().bg(t.accent))))
      .when(Boolean(w?.buttons), (el) => el
        .child(iconButton(t, "minimize", "win-min", () => run("window.minimize")))
        .child(iconButton(t, "maximize", w.maximized ? "win-restore" : "win-max", () => run("window.maximize")))
        .child(iconButton(t, "close-window", "win-close", () => run("window.close"))));
  }
}
