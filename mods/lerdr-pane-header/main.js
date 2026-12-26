// lerdr's pane header: a slim title line over each terminal. The
// focused pane's reads strong; the others stay quiet. Split / zoom / close
// buttons on the focused pane or on hover. Focus follows the pointer: a header
// watches the mouse across the window and takes the focus when the pointer
// moves into its pane (rests 100 ms, no button held).
// Props from the app: { pane, terminal }.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, home, spaces, shared, setShared, layoutOptions } from "herdr";
import { paneTitle, paneUnder, shortFolder } from "./model.js";
import { look, statusMark } from "./look.js";

const asset = (name) => `mods/lerdr-pane-header/${name}.svg`;

function programIcon(color, program) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(13).flex_none().text_color(color)
    : image(program.icon).w(13).h(13).flex_none();
}

export default class LerdrPaneHeader extends View {
  init(_props, cx) {
    this.hovered = false;
    this.width = 0; // the header's width, window px
    this.inside = null; // is the pointer in this pane? null: not seen yet
    this.entry = 0; // counts entries, so a stale timer does nothing
    // a new pane's header fades in. The first frame draws it transparent, then
    // the opacity target flips and GPUI animates the change natively.
    this.shown = false;
    cx.timer.after(30, (cx) => { this.shown = true; cx.notify(); });
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .size(24)
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .flex_none()
      .text_color(t.dim)
      .hover((s) => s.bg(t.point).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(asset(icon)).size(14));
  }

  // Every pane header sees every mouse move. Each reports where its line is;
  // the one whose pane the pointer enters asks for the focus.
  follow(e, cx) {
    const pane = props()?.pane;
    const all = panes();
    const me = all.find((x) => x.pane === pane);
    const shown = spaces().find((s) => s.active)?.tabs.find((tab) => tab.active)?.id;
    // Settings > Look > Focus follows mouse, off: only a click moves the focus.
    if (!this.follows || !me || me.tab !== shown || !e.local_position || !this.width) { this.inside = null; return; }
    // Dragging (a selection, a divider) never moves the focus.
    if (e.pressed_button) { this.entry++; return; }
    const line = {
      x: Math.round(e.position.x - e.local_position.x),
      y: Math.round(e.position.y - e.local_position.y),
      w: Math.round(this.width),
    };
    let rects = shared("merdr.pane.rects") ?? {};
    const old = rects[pane];
    if (!old || old.x !== line.x || old.y !== line.y || old.w !== line.w) {
      rects = Object.fromEntries(Object.entries(rects).filter(([id]) => all.some((x) => x.pane === id)));
      rects[pane] = line;
      setShared("merdr.pane.rects", rects);
    }
    const here = all.filter((x) => x.tab === me.tab);
    const zoomed = here.filter((x) => x.zoomed);
    const ids = (zoomed.length ? zoomed : here).map((x) => x.pane);
    this.point = e.position;
    const inside = paneUnder(rects, ids, e.position) === pane;
    // Only moving in counts: after a keyboard focus change, a resting or
    // jiggling pointer doesn't pull the focus back.
    if (this.inside === null) { this.inside = inside; return; }
    if (inside === this.inside) return;
    this.inside = inside;
    const entry = ++this.entry;
    if (!inside) return;
    cx.timer.after(100, () => {
      if (entry !== this.entry) return;
      // Asked again: on the first move the other headers may not have reported yet.
      if (paneUnder(shared("merdr.pane.rects"), ids, this.point) !== pane) { this.inside = false; return; }
      if (!panes().find((x) => x.pane === pane)?.focused) run("pane.focus", { pane });
    });
  }

  render(_cx) {
    const t = look();
    this.follows = layoutOptions().focus_follows_mouse !== false;
    const pane = props()?.pane;
    const p = panes().find((x) => x.pane === pane);
    if (!p) return div();
    const icon = programIcon(p.focused ? t.foreground : t.dim, p.program);
    const title = paneTitle(p, home());
    const folder = shortFolder(p.cwd, home());
    const where = layoutOptions().pane_where === false ? ""
      : [title.includes(folder) ? "" : folder, p.branch ?? ""].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .id(`rx-head-${pane}`)
      .size_full()
      .pl(16)
      .pr(8)
      .gap(8)
      .items_center()
      .bg(t.surface)
      .opacity(this.shown ? 1 : 0)
      .transition("opacity", { duration: 220, easing: "ease-out" })
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_size_change((size) => { this.width = size.width; })
      .on_window_mouse_move((e, cx) => this.follow(e, cx))
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().flex_initial().min_w(0).max_w(320).truncate().text_size(13).text_color(p.focused ? t.foreground : t.dim)
        .when(p.focused, (el) => el.font_medium()).child(title || "shell"))
      // where it works, as in Herdr's own headers: "~/code/app · main". A
      // shell's title already names its folder, so it adds only the branch.
      .child(div().flex_1().min_w(where ? 40 : 0).truncate().text_size(12).text_color(t.dim).child(where))
      .when(["working", "blocked", "done"].includes(p.status), (el) => el.child(statusMark(t, p.status, `rx-mark-${pane}`, 12)))
      // The buttons fade in where the pointer is; the focused pane keeps them.
      .child(h_flex().id(`rx-acts-${pane}`).flex_none().gap(2).opacity(p.focused || this.hovered ? 1 : 0)
        .transition("opacity", { duration: 120, easing: "ease-out" })
        .child(this.button(t, `rx-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `rx-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `rx-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `rx-x-${pane}`, "close", "pane.close", { pane })));
  }
}
