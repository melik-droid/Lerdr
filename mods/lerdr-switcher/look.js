// What lerdr's mods draw the same way: a space's mark and color, the status
// circles, small icon buttons, keys and the changed-lines count. dev/sync.sh
// copies this file into the mods that import "./look.js".

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, layoutOptions, run, setShared, settings, shared, spaces, theme, window, openOverlay } from "herdr";
import { settle, openGroup, spaceNumber } from "./groups.js";

// The theme, with lerdr's own colors made from its text color where another
// theme was picked: the selection, the hover, a line on the glass, a key.
export function look() {
  const t = theme(), ink = (a) => (/^#[0-9a-f]{6}/i.test(t.foreground ?? "") ? t.foreground.slice(0, 7) + a : t.hover);
  return { ...t, pick: t.pick ?? ink("1a"), point: t.point ?? ink("0d"), edge: t.edge ?? ink("1a"), keycap: t.keycap ?? ink("14") };
}

export const icon = (name) => `mods/lerdr-icons/${name}.svg`;

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// ---- the sidebar's width ----

export const SIDEBAR = 256;
// The rail goes by the width, not a flag. While the sidebar slides (shared
// "merdr.sidebar.slide": its full width) it is drawn at that width.
export const sidebarWidth = () => { const s = find(layout(), "sidebar"); return s?.hidden ? 0 : s?.size?.px ?? SIDEBAR; };
export const narrow = () => !shared("merdr.sidebar.slide") && sidebarWidth() < 160;
// The room the macOS window buttons take, in layout px (they are placed in screen px).
export function lightsWidth() {
  const w = window(), at = layout()?.traffic_lights;
  if (w?.platform !== "macos" || w.titlebar !== "none" || w.fullscreen || !at) return 0;
  return (at[0] * 2 + 54) / (settings()?.zoom || 1);
}

// ---- spaces ----

// A stored color name as drawn: one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export function spaceColor(t, id) {
  return markColor(t, (shared("space.colors") ?? {})[id] ?? "ansi6");
}
export function markColor(t, c) {
  return c.startsWith("#") ? c.slice(0, 7) : (MARK[c] ?? t[c] ?? MARK.ansi6);
}

// The whole leading emoji of a name, with its selectors, modifiers and joiners.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
const emojiOf = (name) => EMOJI.exec(name)?.[0];

// Settings > Look > Space marks: a color dot (an emoji takes its place), or a
// colored square with the first letter. Both sit in a 14 px box, as the status
// circles do, so names line up under each other.
export function spaceMark(t, w) {
  const fill = spaceColor(t, w.id);
  const box = h_flex().w(14).flex_none().items_center().justify_center();
  if (layoutOptions().space_marks === "letter") return box.child(h_flex().size(14).flex_none().rounded(4).bg(fill).items_center().justify_center()
    .text_size(9).font_bold().text_color("#ffffff").child(emojiOf(w.name) ?? ([...w.name][0]?.toUpperCase() ?? "?")));
  const emoji = emojiOf(w.name);
  return box.child(emoji ? div().text_size(12).child(emoji) : div().size(7).rounded_full().bg(fill));
}
// A dot leaves the emoji to the mark, so the name drops it.
export function spaceLabel(name) {
  const emoji = layoutOptions().space_marks !== "letter" && emojiOf(name);
  return emoji ? name.slice(emoji.length).trimStart() || name : name;
}

// The groups of spaces, up to date with the spaces there are and the one shown
// (see groups.js); undefined or null without any.
export const GROUPS = "lerdr.groups";
export function groupsNow() {
  const was = shared(GROUPS), sp = spaces();
  const now = settle(was, sp.map((s) => s.id), sp.find((s) => s.active)?.id ?? null);
  if (now !== was) setShared(GROUPS, now);
  return now;
}

// Shows a group, and the space last looked at in it.
export function goGroup(id) {
  const { groups, space } = openGroup(shared(GROUPS), id, spaces().map((s) => s.id));
  setShared(GROUPS, groups);
  if (space && !spaces().find((s) => s.id === space)?.active) run("space.select", { id: space });
}

// ---- states ----

// One family of circles: filled with a mark (needs you), a turning ring
// (working), filled with a check (done), an empty ring (idle). The resting ones
// are stacked, so a change fades from one to the other; the ring that turns is
// only there while it turns.
const REST = [["blocked", "status-need"], ["done", "status-done"], ["idle", "status-idle"]];
export function statusMark(t, status, id, size = 14) {
  const s = status === "error" ? "blocked" : status;
  return div().relative().size(size).flex_none()
    .children(REST.map(([name, file]) => div().id(`${id}-${name}`).absolute().top(0).left(0).size(size)
      .opacity(s === name ? 1 : 0).transition("opacity", { duration: 160, easing: "ease-out" })
      .child(svg(icon(file)).size(size).text_color(name === "idle" ? t.dim : t[name]))))
    .when(s === "working", (el) => el.child(div().absolute().top(0).left(0).size(size)
      .child(svg(icon("status-work")).size(size).text_color(t.working).spin(1400))));
}

// ---- small things ----

export const stop = (_e, cx) => cx.stop_propagation();

// `action` null: the caller says what a press does (opens() in menus.js).
export function iconButton(t, id, name, action, size = 28) {
  const el = div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(7)
    .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.point).text_color(t.foreground))
    .child(svg(icon(name)).size(size > 24 ? 15 : 13));
  return action ? el.on_mouse_down("left", stop).on_click(action) : el;
}

// The 2px above the text put its capitals in the middle: a line's own box sits high.
export function keyCap(t, text) {
  return div().flex_none().min_w(18).h(18).px(5).pt(2).flex().items_center().justify_center().rounded(4)
    .bg(t.keycap).text_size(10.5).font_medium().text_color(t.muted).child(text);
}

// "+86 −4"; null when there is nothing to say.
export function diffMark(t, d, size = 12) {
  if (!d) return null;
  return h_flex().flex_none().gap(5).text_size(size)
    .when(d.add > 0, (el) => el.child(div().text_color(t.done).child(`+${d.add}`)))
    .when(d.del > 0, (el) => el.child(div().text_color(t.blocked).child(`−${d.del}`)));
}

export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// How the sidebar is drawn (its Display menu), for every window of this app.
export const VIEW = { mode: "nested", idle: true, branch: true, sort: "priority" };
export const viewOf = () => ({ ...VIEW, ...(shared("lerdr.view") ?? {}) });

// The command that goes to this space (keys.json binds it to ctrl-1 to ctrl-9).
export const spaceKey = (id) => `lerdr-bar.space-${spaceNumber(shared(GROUPS), spaces().map((s) => s.id), id)}`;

// A terminal over the tab, under lerdr-peek's bar, which says how to close it.
export const peekAt = (terminal, title) => openOverlay({ kind: "dialog", width: 0.8, height: 0.8, layout: { type: "column", children: [
  { type: "block", size: { px: 40 }, content: { mod: "lerdr-peek", props: { terminal, title } } },
  { type: "block", content: { terminal } }] } });
