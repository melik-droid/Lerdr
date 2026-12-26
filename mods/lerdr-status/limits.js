// The plan limits of the agents people run, all in one shape:
// { label, name, pct, resets, elapsed }, `resets` null for a window that has not
// started yet, `elapsed` how much of it has gone by (0..1).

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const number = (x) => (x === null || x === undefined || x === "" ? NaN : Number(x));

// One window as shown now. Past its end nothing of it is used, until its agent
// says otherwise: agents only start the next one when they are used again.
function shown({ label, name, span, pct, resets }, now) {
  if (!(resets > now)) return { label, name, pct: 0, resets: null, elapsed: 0 };
  return { label, name, pct: Math.min(100, Math.max(0, Math.round(pct))), resets, elapsed: Math.min(1, Math.max(0, 1 - (resets - now) / span)) };
}

// ---- Claude Code: what its status line was last given ----

const CLAUDE = [["five_hour", "5h", "5-hour window", 5 * HOUR], ["seven_day", "Week", "Weekly", 7 * DAY]];

// The newest word on each window. Every open session writes the same file, and one
// that has sat idle for hours still writes the limits of back then: a window that
// ends earlier than the one known, or says less was used of the same one, is old.
export function newerLimits(known, given) {
  const out = { ...known };
  for (const [key] of CLAUDE) {
    const pct = number(given?.[key]?.used_percentage), resets = number(given?.[key]?.resets_at) * 1000;
    if (!Number.isFinite(pct) || !Number.isFinite(resets)) continue;
    const had = out[key];
    if (!had || resets > had.resets || (resets === had.resets && pct > had.pct)) out[key] = { pct, resets };
  }
  return out;
}

// None once every window known has ended: Claude Code hasn't been used for a week.
export function claudeLimits(known, now) {
  if (!CLAUDE.some(([key]) => known?.[key]?.resets > now)) return [];
  return CLAUDE.filter(([key]) => known[key]).map(([key, label, name, span]) => shown({ label, name, span, ...known[key] }, now));
}

// ---- Codex: `codex app-server`, account/rateLimits/read ----

const spanName = (mins) => mins === 300 ? ["5h", "5-hour window"] : mins === 10080 ? ["Week", "Weekly"]
  : mins >= 40000 && mins <= 45000 ? ["Month", "Monthly"]
  : mins % 1440 === 0 ? [`${mins / 1440}d`, `${mins / 1440}-day window`] : [`${Math.round(mins / 60)}h`, `${Math.round(mins / 60)}-hour window`];

// What is worth keeping of the answer; null when it isn't one.
export function readCodex(stdout) {
  for (const line of String(stdout ?? "").split("\n")) {
    let limits;
    try { limits = JSON.parse(line)?.result?.rateLimits; } catch { continue; }
    if (!limits) continue;
    const windows = [limits.primary, limits.secondary].flatMap((w) => {
      const mins = number(w?.windowDurationMins), pct = number(w?.usedPercent), resets = number(w?.resetsAt) * 1000;
      if (!(mins > 0) || !Number.isFinite(pct)) return [];
      const [label, name] = spanName(mins);
      return [{ label, name, span: mins * MIN, pct, resets: Number.isFinite(resets) ? resets : null }];
    });
    return windows.length ? [{ name: null, windows }] : null;
  }
  return null;
}

// ---- Antigravity: `agy usage --json` ----

const AGY = { "5h": ["5h", "5-hour window", 5 * HOUR], weekly: ["Week", "Weekly", 7 * DAY] };

// Its models are in groups, each with limits of its own.
export function readAntigravity(stdout) {
  let groups;
  try { groups = JSON.parse(stdout)?.command?.data?.groups; } catch { return null; }
  if (!Array.isArray(groups)) return null;
  const out = groups.flatMap((g) => {
    const windows = (Array.isArray(g?.buckets) ? g.buckets : []).flatMap((b) => {
      const left = number(b?.remaining_fraction), kind = Object.hasOwn(AGY, b?.window) ? AGY[b.window] : null;
      if (!kind || !Number.isFinite(left)) return [];
      const [label, name, span] = kind, resets = Date.parse(b.reset_time ?? "");
      return [{ label, name, span, pct: (1 - left) * 100, resets: Number.isFinite(resets) ? resets : null }];
    }).sort((a, b) => a.span - b.span);
    return windows.length ? [{ name: typeof g.name === "string" ? g.name : null, windows }] : [];
  });
  return out.length ? out : null;
}

// Groups as shown now: [{ name, limits }].
export const groupLimits = (groups, now) => (groups ?? []).map((g) => ({ name: g.name, limits: g.windows.map((w) => shown(w, now)) }));

// The strip has room for one group: the one closest to a limit.
export function tightest(groups) {
  const most = (g) => Math.max(...g.limits.map((l) => l.pct));
  return groups.reduce((best, g) => (!best || most(g) > most(best) ? g : best), null)?.limits ?? [];
}

// Asking starts a program, so: every ten minutes, or once an agent of that kind has
// ended a turn, but not twice in a minute.
export function askDue(now, at, turnEnded) {
  return !at || now - at > 10 * MIN || (turnEnded && now - at > MIN);
}

// How tall the popup comes out, to open it over the strip and never over its own
// button. `groups`: how many limits each has; `rows`: of the last session, or null.
export function popupHeight(groups, rows) {
  const several = groups.length > 1 ? 30 : 0; // their names
  const limits = groups.reduce((sum, n) => sum + 14 + several + n * 56 + (n - 1) * 12, 0);
  return 56 + limits + (rows === null ? 0 : 47 + rows * 25.5);
}
