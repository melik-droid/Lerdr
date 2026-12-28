// Lerdr's popup look, shared by every list Lerdr opens (Go to, Open folder in,
// Claude sessions, the agent switcher, the new tab menu, context menus, the
// inbox). One top line (a search field or a title), rows that are picked with
// a soft tint instead of a solid block, small section labels, and a footer that
// says which keys do what. dev/sync.sh copies this file into the mods that
// import "./sheet.js".

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { keys, layoutOptions, shared, window } from "herdr";

// Row heights, for lists: a popup is as tall as its content, but a list that
// scrolls must be given its height.
export const ROW = 34;
export const ROW2 = 46;

// A theme color with an alpha, when it is a plain #rrggbb.
export const alpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + a : c);
// The picked row, and a row under the pointer.
export const picked = (t) => alpha(t.foreground, "17");
export const pointed = (t) => alpha(t.foreground, "0b");

// The body of a popup: it takes the overlay's width and is as tall as it needs.
export function sheet(t, id) {
  return v_flex().id(id).w_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(13);
}

// A panel's own frame (mod.json: frame none), so it comes in with what it holds:
// drawn a little high and clear once (`risen` false), then GPUI brings it in.
export function framed(t, el, risen) {
  return el.rounded(10).border(1).border_color(t.border).shadow_lg()
    .top(risen ? 0 : -10).opacity(risen ? 1 : 0)
    .transition("top", { duration: 180, easing: "ease-out" }).transition("opacity", { duration: 140, easing: "ease-out" });
}

// The top line as a search field: a magnifier, the field, and whatever goes on
// its right (a place, a count).
export function searchLine(t, state, right) {
  return h_flex().flex_none().h(48).pl(16).pr(12).gap(10).items_center().border_b(1).border_color(t.border)
    .child(svg("mods/lerdr-icons/search.svg").size(16).flex_none().text_color(t.dim))
    .child(Input.new(state).flex_1().min_w(0).h_full().px(0).border_0().bg(t.popover).text_size(14))
    .when(Boolean(right), (el) => el.child(right));
}

// The top line as a title: an icon, the title, a chip for where it applies.
export function titleLine(t, { icon, title, where, right }) {
  return h_flex().flex_none().h(46).pl(16).pr(12).gap(10).items_center().border_b(1).border_color(t.border)
    .when(Boolean(icon), (el) => el.child(icon))
    .child(div().flex_none().text_size(13.5).font_semibold().text_color(t.foreground).child(title))
    .when(Boolean(where), (el) => el.child(chip(t, where)))
    .child(div().flex_1())
    .when(Boolean(right), (el) => el.child(right));
}

// A quiet label for a place or a count.
export function chip(t, text) {
  return div().min_w(0).truncate().px(7).h(20).flex().items_center().rounded(6)
    .bg(pointed(t)).text_size(11.5).text_color(t.muted).child(text);
}

// A colored tag ("Running", "needs you").
export function tag(t, text, color) {
  return div().flex_none().px(6).h(18).flex().items_center().rounded(5)
    .bg(alpha(color, "24")).text_size(10.5).font_medium().text_color(color).child(text);
}

// A small label over a group of rows.
export function section(t, text, count) {
  return h_flex().flex_none().px(16).pt(10).pb(4).gap(6).items_center().text_size(11).font_medium().text_color(t.dim)
    .child(div().child(text))
    .when(count > 0, (el) => el.child(div().text_color(t.muted).child(String(count))));
}

// A thin line between groups.
export function rule(t) {
  return div().flex_none().mx(12).my(5).h(1).bg(t.border);
}

// The box an icon sits in, so titles line up whatever the icon.
export function iconBox(child, size = 20) {
  return div().size(size).flex_none().flex().items_center().justify_center().child(child);
}

// One row. `on`: picked (by the keys, or last pointed at). `sub`: a second
// line. `meta`: what goes on its right (time, tag, key). `muted`: can't be
// chosen now. `danger`: it closes or removes something. `compact`: a menu's
// row (30 px).
export function row(t, { id, on, icon, title, sub, meta, muted, bold, danger, compact, onClick, onPoint, tall }) {
  const two = Boolean(sub) || tall;
  return h_flex().id(id).flex_none().h(two ? ROW2 : compact ? 30 : ROW).mx(compact ? 5 : 6).px(compact ? 8 : 10).gap(compact ? 9 : 10).items_center().rounded(compact ? 6 : 8)
    .when(!muted, (el) => el.cursor_pointer())
    .when(on, (el) => el.bg(picked(t)))
    .when(!on && !muted, (el) => el.hover((s) => s.bg(pointed(t))))
    .when(Boolean(onPoint), (el) => el.on_hover((over, cx) => { if (over) onPoint(cx); }))
    .when(Boolean(onClick) && !muted, (el) => el.on_click(onClick))
    .when(Boolean(icon), (el) => el.child(iconBox(icon)))
    .child(v_flex().flex_1().min_w(0).gap(two ? 1 : 0)
      .child(div().truncate().text_size(13).when(Boolean(bold), (d) => d.font_medium())
        .text_color(muted ? t.dim : danger ? t.blocked : t.foreground).child(title))
      .when(Boolean(sub), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(sub))))
    .children((meta ?? []).filter(Boolean));
}

// A key, drawn as a key.
export function key(t, text) {
  return div().flex_none().min_w(18).h(18).px(4).flex().items_center().justify_center().rounded(4)
    .border(1).border_color(t.border).bg(pointed(t)).text_size(10.5).text_color(t.muted).child(text);
}

// Time, a count or a key number on a row's right.
export function note(t, text) {
  return div().flex_none().text_size(11).text_color(t.dim).child(text);
}

// The bottom line: which keys do what, and something on the right.
export function keysLine(t, hints, right) {
  return h_flex().flex_none().h(34).px(14).gap(14).items_center().border_t(1).border_color(t.border)
    .text_size(11.5).text_color(t.dim)
    .children(hints.map(([keys, label]) => h_flex().gap(5).items_center()
      .children(keys.split(" ").map((k) => key(t, k)))
      .child(div().child(label))))
    .child(div().flex_1())
    .when(Boolean(right), (el) => el.child(div().min_w(0).truncate().child(right)));
}

// Nothing to show: a short line, and what to do about it.
export function empty(t, text, hint) {
  return v_flex().flex_none().px(16).py(22).gap(4).items_center()
    .child(div().text_size(12.5).text_color(t.muted).child(text))
    .when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint)));
}

// A list `height` px tall at most (the rows' heights added up), scrolling past `max`.
// With a ScrollHandle, scroll_to_item(i) keeps the picked row (the i-th child) in view.
export function list(id, height, max, handle) {
  return v_flex().id(id).flex_none().h(Math.min(max, height + 12)).py(6).gap(0).overflow_y_scrollbar()
    .when(Boolean(handle), (el) => el.track_scroll(handle));
}

// The person's keys for a command, drawn the macOS way (⌘⇧O).
export function keyLabel(binding, mac) {
  if (!binding) return "";
  const mods = mac
    ? { cmd: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥", option: "⌥", fn: "Fn" }
    : { cmd: "Super+", ctrl: "Ctrl+", shift: "Shift+", alt: "Alt+", option: "Alt+", fn: "Fn+" };
  const parts = binding.endsWith("--") ? [...binding.slice(0, -2).split("-"), "-"] : binding.split("-");
  const names = { enter: "↵", escape: "Esc", tab: "⇥", backspace: "⌫", left: "←", right: "→", up: "↑", down: "↓", space: "Space" };
  return parts.map((p) => mods[p.toLowerCase()] ?? names[p.toLowerCase()] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join("");
}

// The key bound to an action, as text; "" when there is none.
export const shortcut = (action) => keyLabel(keys().find((k) => (k.section === `layout:${shared("layout")}` || k.section === "global") && k.action === action)?.keys, window()?.platform === "macos");

// The key shown at the end of a tab or a space, like "⌘2"; "" when switched off.
export const numberKey = (action) => (layoutOptions().shortcut_numbers === false ? "" : shortcut(action));
