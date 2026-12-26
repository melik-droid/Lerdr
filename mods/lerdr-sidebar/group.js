// The small window for one group of spaces (a workspace, on screen): its name, its color, and Create or
// Delete. Opened by the + and by right-clicking a group at the sidebar's bottom.

import { div, svg } from "gpui-kit";
import { h_flex, InputState, Input } from "gpui-base";
import { closeOverlay, props, setShared, shared, spaces } from "herdr";
import { addGroup, editGroup, removeGroup } from "./groups.js";
import { icon, markColor, GROUPS, PALETTE } from "./look.js";
import { sheet, section, row, rule } from "./sheet.js";

export class GroupForm {
  constructor(id, cx) {
    const s = shared(GROUPS), all = s?.list ?? [], mine = all.find((g) => g.id === id);
    this.id = mine?.id ?? null;
    this.name = mine?.name ?? "";
    const uses = (c) => all.filter((g) => g.color === c).length;
    this.color = mine?.color ?? PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    this.input = InputState.new({ value: this.name, placeholder: "Name" });
    if (this.name) this.input.set_selected_range({ start: 0, end: this.name.length });
    this.input.on("change", (_e, cx) => { this.name = this.input.value(); this.save(); cx.notify(); });
    this.input.on("submit", () => this.done());
    this.input.focus();
    // A popup can lose the keyboard to the terminal while it opens.
    cx.timer.after(120, () => this.input.focus());
  }

  // An existing group changes as you type; a new one waits for Create.
  save() {
    const name = this.name.trim();
    if (this.id) setShared(GROUPS, editGroup(shared(GROUPS), this.id, { ...(name ? { name } : {}), color: this.color }));
  }

  done() {
    const name = this.name.trim();
    if (!this.id) {
      if (!name) return;
      setShared(GROUPS, addGroup(shared(GROUPS), { id: `g${Date.now().toString(36)}`, name, color: this.color }, spaces().map((s) => s.id), props().take));
    }
    closeOverlay(props().overlay);
  }

  remove() {
    setShared(GROUPS, removeGroup(shared(GROUPS), this.id));
    closeOverlay(props().overlay);
  }

  body(t) {
    const ready = Boolean(this.name.trim()), first = !shared(GROUPS)?.list?.length;
    return sheet(t, "sidebar-group").py(5)
      .child(section(t, this.id ? "Workspace" : "New workspace").px(13).pt(5))
      .child(div().px(10).pb(8).child(Input.new(this.input).w_full().h(30).px(9).rounded(7).border(1).border_color(t.input).bg(t.popover).text_size(13)))
      .child(h_flex().px(11).pb(8).gap(4).children(PALETTE.map((c) => div().id(`color-${c}`).size(26).flex().items_center().justify_center().rounded(7).cursor_pointer()
        .when(c === this.color, (el) => el.bg(t.pick)).when(c !== this.color, (el) => el.hover((s) => s.bg(t.point)))
        .on_click((_e, cx) => { this.color = c; this.save(); cx.notify(); })
        .child(div().size(12).rounded_full().bg(markColor(t, c))))))
      .when(!this.id && first, (el) => el.child(div().px(13).pb(8).text_size(12).text_color(t.dim).child("Workspaces keep spaces apart, like work and home. All your spaces start in this one; right-click a space to move it.")))
      .when(!this.id, (el) => el.child(h_flex().id("group-create").mx(10).mb(5).h(30).items_center().justify_center().rounded(7).font_medium()
        .when(ready, (x) => x.bg(t.accent).text_color(t.popover).cursor_pointer().on_click(() => this.done()))
        .when(!ready, (x) => x.bg(t.point).text_color(t.dim)).child("Create")))
      .when(Boolean(this.id), (el) => el.child(rule(t)).child(row(t, {
        id: "group-delete", compact: true, danger: true, title: "Delete workspace", icon: svg(icon("x")).size(14).text_color(t.blocked),
        onClick: () => this.remove(),
      })).child(div().px(13).pb(5).text_size(12).text_color(t.dim).child("Its spaces stay open.")));
  }
}
