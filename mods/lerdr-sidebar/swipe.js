// Two fingers sideways over the sidebar go to the workspace beside: one per
// swipe, however long it is and however long it glides on. Pure logic.

const FAR = 30; // px sideways that count as a swipe
const SURE = 6; // px until it is known which way the fingers go
const REST = 400; // ms without an event after which a new swipe starts

export const still = () => ({ x: 0, y: 0, way: null, done: false, at: -Infinity });

// Takes one on_scroll_wheel event at time `now` into `s`. Gives back `step`: the
// workspace to go to (1 the next, -1 the one before, 0 stay), and `sideways`: the
// event belongs to a swipe, so the list under it must not scroll by it.
export function swipe(s, e, now) {
  const { x, y } = e.delta, lines = Boolean(e.delta_lines);
  if (e.touch_phase === "started" || now - s.at > REST) Object.assign(s, still());
  s.at = now;
  s.x += x;
  s.y += y;
  // The first few px settle it, so that a list being scrolled never changes page.
  if (!s.way && (lines || Math.hypot(s.x, s.y) >= SURE)) s.way = Math.abs(s.x) > Math.abs(s.y) ? "side" : "list";
  const sideways = s.way ? s.way === "side" : Math.abs(x) > Math.abs(y);
  if (s.way !== "side" || s.done || (!lines && Math.abs(s.x) < FAR)) return { step: 0, sideways };
  s.done = true;
  return { step: s.x < 0 ? 1 : -1, sideways };
}
