// The window darkens behind a panel (Go to, the inbox, Open folder in, Claude
// sessions), softly, and comes back when it closes. Herdr's own dialogs darken it
// too, but at once, and only for a panel in their place; so the panels stay popups
// and lerdr-dim is a window over everything else, under them. dev/sync.sh copies
// this file into the mods that import it.

import { closeOverlay, openOverlay, setShared, shared } from "herdr";

export const DIM = "lerdr.dim"; // { for, at }: the overlay it is dark for (null: none), and since when
export const FADE_IN = 180, FADE_OUT = 140; // ms

// Still dark for the panel before (one panel opened from another): it stays so.
export const stillDark = (was, now) => Boolean(was && (was.for || now - was.at < FADE_OUT));

export function dim(overlay) {
  const now = Date.now(), was = shared(DIM), dark = stillDark(was, now);
  setShared(DIM, { for: overlay, at: now });
  // One panel at a time: Herdr would leave the last one open under this one.
  if (was?.for && was.for !== overlay) closeOverlay(was.for);
  // The key keeps it to one: a new one takes the place of the last.
  openOverlay({ mod: "lerdr-dim", kind: "window", key: "lerdr-dim", frame: "none", at: { x: 0, y: 0 }, width: 1, height: 1, props: { dark } });
}

// Only the panel it is dark for can end it: the one before closes after the next opened.
export function undim(overlay) {
  if (overlay && shared(DIM)?.for === overlay) setShared(DIM, { for: null, at: Date.now() });
}
