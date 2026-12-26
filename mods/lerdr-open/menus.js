// A button that opens a popup, and closes it when pressed again. Herdr closes a
// popup on any press beside it, its own button included, before the button hears of
// it: without this the click that follows opens it again. The popup's View says when
// it closes, with `menuClosed(name)` in its `close()`. dev/sync.sh copies this file
// into the mods that import it.

import { shared, setShared } from "herdr";

const CLOSED = "lerdr.menu.closed"; // { name, at }: the popup that closed last, and when
const SAME_PRESS = 200; // ms between the two, at most

let press = null; // the one under way: { name, shut, bounds }

export function menuClosed(name) {
  if (name) setShared(CLOSED, { name, at: Date.now() });
}

// `open(bounds)`: where the button is in the window, when known.
export function opens(el, name, open) {
  return el
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      const last = shared(CLOSED);
      press = { name, shut: last?.name === name && Date.now() - last.at < SAME_PRESS, bounds: e.bounds };
      if (press.shut) setShared(CLOSED, null); // it answers for this press only
    })
    .on_click(() => {
      const mine = press?.name === name ? press : null;
      press = null;
      if (!mine?.shut) open(mine?.bounds);
    });
}

// Where a popup goes so its button stays in sight, to be pressed again: under it, or
// over it for one at the bottom. `tall`: the popup's height in layout px.
const GAP = 4;
export const under = (button) => (button ? { x: button.x, y: button.y + button.height + GAP } : "pointer");
export const over = (button, tall, zoom = 1, gap = GAP) => (button ? { x: button.x, y: Math.max(0, button.y - gap - tall * zoom) } : "pointer");
