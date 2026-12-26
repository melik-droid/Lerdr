// Lerdr: a floating notes window over every space (cmd-shift-n, or "Notes" in
// the command palette, opens and closes it). Up to five notes, each named by its
// first line; drag the window by its top, it stays where dropped and comes back
// after a restart while it was open. Notes are saved as you type to
// data/merdr/notes.json in Herdr's folder.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, theme, appHome, readTextFile, writeTextFile, checking, setShared, shared } from "herdr";
import { noteLabel } from "./model.js";

const MAX = 5;
const stop = (_e, cx) => cx.stop_propagation();

export default class LerdrNotes extends View {
  init(_props, cx) {
    this.path = `${appHome()}/data/merdr/notes.json`;
    this.notes = [""];
    this.at = 0;
    this.saved = null; // the file's text as last read or written (null: no file yet)
    this.dirty = false;
    this.area = TextareaState.new({ placeholder: "Write something down…" });
    this.area.set_soft_wrap(true);
    this.area.on("change", (_e, cx) => {
      this.notes[this.at] = this.area.value();
      this.dirty = true;
      cx.notify();
    });
    // The toggle (lerdr-status) closes this window by its id.
    if (props()?.overlay) setShared("merdr.notes.overlay", props().overlay);
    if (checking()) return;
    cx.spawn(async (cx) => {
      const text = await readTextFile(this.path).catch(() => null);
      this.saved = text;
      try {
        const data = JSON.parse(text ?? "null");
        if (Array.isArray(data?.notes) && data.notes.length) {
          this.notes = data.notes.slice(0, MAX).map((n) => String(n?.text ?? ""));
          this.at = Math.min(Number(data.at) || 0, this.notes.length - 1);
        }
      } catch {}
      this.area.set_value(this.notes[this.at]);
      this.area.focus();
      cx.notify();
    });
    cx.timer.every(700, () => { if (this.dirty) this.save(); });
  }

  async save() {
    this.dirty = false;
    const text = JSON.stringify({ notes: this.notes.map((t) => ({ text: t })), at: this.at }, null, 2) + "\n";
    if (text === this.saved) return;
    try {
      await writeTextFile(this.path, text, this.saved);
      this.saved = text;
    } catch {
      // Changed on disk meanwhile (another window): write over what is there now.
      this.saved = await readTextFile(this.path).catch(() => null);
      this.dirty = true;
    }
  }

  async close() {
    if (shared("merdr.notes.overlay") === props()?.overlay) setShared("merdr.notes.overlay", null);
    if (this.dirty) await this.save();
  }

  pick(i, cx) {
    this.notes[this.at] = this.area.value();
    this.at = i;
    this.area.set_value(this.notes[i]);
    this.area.focus();
    this.dirty = true;
    cx.notify();
  }

  render() {
    const t = theme();
    const tab = (text, i) => {
      const on = i === this.at;
      // Only an empty note can go, so nothing written is lost by a stray click.
      const removable = on && !text.trim() && this.notes.length > 1;
      return h_flex().id(`note-${i}`).h(24).px(8).gap(4).max_w(110).flex_none().items_center().rounded(6).text_size(12)
        .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected)).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => this.pick(i, cx))
        .child(div().min_w(0).truncate().child(noteLabel(text, i)))
        .when(removable, (el) => el.child(div().id(`note-x-${i}`).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.notes.splice(i, 1);
            this.at = Math.max(0, i - 1);
            this.area.set_value(this.notes[this.at]);
            this.dirty = true;
            cx.notify();
          })
          .child("×")));
    };
    return v_flex().size_full().bg(t.popover).text_color(t.foreground)
      // The top line is where the window is dragged from.
      .child(h_flex().flex_none().h(36).pl(10).pr(6).gap(2).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/lerdr-notes/notes.svg").size(14).flex_none().text_color(t.muted).mr(4))
        .children(this.notes.map(tab))
        .when(this.notes.length < MAX, (el) => el.child(div().id("note-add").size(24).flex_none().flex().items_center().justify_center()
          .rounded(6).text_size(15).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New note")
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { this.notes.push(""); this.pick(this.notes.length - 1, cx); })
          .child("+")))
        .child(div().flex_1())
        .child(div().id("notes-close").size(24).flex_none().flex().items_center().justify_center().rounded(6)
          .text_size(15).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close (cmd-shift-n)")
          .on_mouse_down("left", stop)
          .on_click(() => closeOverlay(props()?.overlay))
          .child("×")))
      .child(div().flex_1().min_h(0).p(8).on_mouse_down("left", stop)
        .child(Textarea.new(this.area).size_full().px(6).py(4).border_0().bg(t.popover).text_size(13)));
  }
}
