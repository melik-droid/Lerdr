// When to look for a new Lerdr, and what update.sh's answer means.

const DAY = 24 * 60 * 60 * 1000;

// Once a day, while the person is in another app: installing draws Lerdr anew.
// After two days it no longer waits for that. `last` is null the first time,
// which only starts the count.
export function updateDue(now, last, active) {
  if (!Number.isFinite(last) || last === null) return false;
  return now - last > (active ? 2 * DAY : DAY);
}

// { state, version, note, why } from what update.sh printed.
export function updateAnswer(stdout) {
  const [first = "", note = ""] = String(stdout ?? "").trim().split("\n");
  const [, state = "failed", rest = ""] = /^(current|new|installing|edited|unmanaged|failed)(?: (.*))?$/.exec(first) ?? [];
  return state === "failed" ? { state, why: rest || "no answer" } : { state, version: rest, note };
}
