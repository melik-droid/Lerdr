// Where Lerdr's notes sit: in the bottom right corner, above the strip along the
// bottom, a newer one over those still up.

export const CARD = { width: 340, height: 76 };
export const SIDE = 16; // to the window's edge; the card slides in from there
const OVER = 10; // over the strip
const GAP = 8;

// The lowest place no note has now. `up`: [{ slot, until }], until (ms) when it is
// surely gone, for one that went without saying so.
export function freeSlot(up, now) {
  const taken = new Set((Array.isArray(up) ? up : []).filter((n) => n.until > now).map((n) => n.slot));
  let slot = 0;
  while (taken.has(slot)) slot++;
  return slot;
}

// The top left of a note's window, in window px. `strip`: the height of what is
// along the bottom, in layout px like the card; `zoom`: Herdr's. Null when it
// wouldn't fit under the top edge.
export function noteSpot(view, slot, strip, zoom) {
  const y = view.height - (strip + OVER + CARD.height + slot * (CARD.height + GAP)) * zoom;
  return y < 0 ? null : { x: Math.max(0, view.width - (CARD.width + SIDE) * zoom), y };
}
