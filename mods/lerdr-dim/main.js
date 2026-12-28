// Lerdr: what darkens the window behind a panel. dim.js opens it and says when to go.

import { View, div } from "gpui-kit";
import { props, shared, closeOverlay } from "herdr";
import { DIM, FADE_IN, FADE_OUT, undim } from "./dim.js";

const DARK = "#00000059"; // as much as Herdr's own dialogs

export default class Dim extends View {
  init(_props, cx) {
    this.shown = Boolean(props()?.dark); // clear once, then GPUI brings it in
    this.on = true;
    cx.timer.after(16, (cx) => { this.shown = true; cx.notify(); });
    // Asked here and not in render(), which a window out of sight doesn't get to.
    cx.timer.every(40, (cx) => {
      if (!this.on || shared(DIM)?.for) return;
      this.on = false;
      cx.notify();
      cx.timer.after(FADE_OUT + 20, () => closeOverlay(props()?.overlay));
    });
  }

  // A press beside the panel closes it, and is not for what is under here. It ends
  // the dark by itself too, so that can't outstay a panel that went without a word.
  press(cx) {
    cx.stop_propagation();
    const panel = shared(DIM)?.for;
    if (panel) closeOverlay(panel);
    undim(panel);
  }

  render() {
    return div().id("lerdr-dim").size_full().bg(DARK)
      .opacity(this.on && this.shown ? 1 : 0).transition("opacity", { duration: this.on ? FADE_IN : FADE_OUT, easing: "ease-out" })
      .on_mouse_down("left", (_e, cx) => this.press(cx)).on_mouse_down("right", (_e, cx) => this.press(cx));
  }
}
