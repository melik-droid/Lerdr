// Groups of spaces (work, home, ...), called workspaces on screen: the sidebar
// shows one at a time. Pure logic;
// look.js reads and writes the shared state "lerdr.groups":
//   { list: [{ id, name, color }], of: { space: group }, last: { group: space }, at, seen }
// `at`: the group shown. `seen`: the shown space it was last matched to, so that
// picking an empty group holds until another space is looked at.
// dev/sync.sh copies this file into the mods that import "./groups.js".

const has = (s) => Boolean(s?.list?.length);

export const groupOf = (s, space) => (has(s) ? s.of[space] ?? s.at : null);

// Brings the state up to date with the spaces there are and the one shown: an
// unknown space joins the group shown, then the group shown follows the space.
// Gives back the same object when nothing changed. Spaces that are gone keep
// their group: another machine's come back when it connects.
export function settle(s, spaces, active) {
  if (!has(s)) return s;
  const ids = new Set(s.list.map((g) => g.id));
  let at = ids.has(s.at) ? s.at : s.list[0].id;
  const fresh = spaces.filter((id) => !ids.has(s.of[id]));
  const of = fresh.length ? { ...s.of, ...Object.fromEntries(fresh.map((id) => [id, at])) } : s.of;
  let { last, seen } = s;
  if (active && active !== seen) { at = of[active]; seen = active; }
  if (active && of[active] === at && last[at] !== active) last = { ...last, [at]: active };
  return at === s.at && of === s.of && last === s.last && seen === s.seen ? s : { ...s, at, of, last, seen };
}

// The first group takes every space there is; a later one starts with those in
// `take`, or empty.
export function addGroup(s, group, spaces, take = []) {
  if (!has(s)) return { list: [group], of: Object.fromEntries(spaces.map((id) => [id, group.id])), last: {}, at: group.id, seen: null };
  return moveSpace({ ...s, list: [...s.list, group], at: group.id }, take, group.id);
}

export const editGroup = (s, id, patch) => ({ ...s, list: s.list.map((g) => (g.id === id ? { ...g, ...patch } : g)) });

// `space`: one, or a list of them.
export const moveSpace = (s, space, id) => ({ ...s, of: { ...s.of, ...Object.fromEntries([space].flat().map((one) => [one, id])) } });

// Its spaces go to the first group left. null: that was the last one.
export function removeGroup(s, id) {
  const list = s.list.filter((g) => g.id !== id);
  if (!list.length) return null;
  const first = list[0].id, { [id]: _gone, ...last } = s.last;
  return { ...s, list, last, at: s.at === id ? first : s.at,
    of: Object.fromEntries(Object.entries(s.of).map(([space, g]) => [space, g === id ? first : g])) };
}

// Shows a group: the new state, and the space to go to (null: it has none).
export function openGroup(s, id, spaces) {
  const mine = spaces.filter((space) => s.of[space] === id);
  return { groups: { ...s, at: id }, space: mine.includes(s.last[id]) ? s.last[id] : mine[0] ?? null };
}

// The group `by` places on (1 or -1), round the ends unless `round` is false.
// null: there is no other.
export function stepGroup(s, by, round = true) {
  const n = s?.list?.length ?? 0, at = n > 1 ? s.list.findIndex((g) => g.id === s.at) : -1;
  return at < 0 ? null : s.list[round ? (at + by + n) % n : at + by]?.id ?? null;
}

// The nth space (from 1) as the sidebar lists them: of the group shown, or of all
// without groups. null: there is none, and nothing should move.
export const nthSpace = (s, spaces, n) => (has(s) ? spaces.filter((id) => groupOf(s, id) === s.at) : spaces)[n - 1] ?? null;

// Where a space stands in its own group, from 1: the n that nthSpace finds it by.
export const spaceNumber = (s, spaces, id) => (has(s) ? spaces.filter((one) => groupOf(s, one) === groupOf(s, id)) : spaces).indexOf(id) + 1;

// The groups out of sight where an agent waits for the person.
export function waiting(s, agents) {
  return new Set(agents.filter((a) => a.status === "blocked").map((a) => groupOf(s, a.space)).filter((id) => id && id !== s.at));
}

// The places of the group shown. A worktree listed without its main isn't indented.
export function inGroup(s, places) {
  if (!has(s)) return places;
  const mine = places.filter((p) => groupOf(s, p.w.id) === s.at);
  const mains = new Set(mine.filter((p) => !p.tree && p.g).map((p) => p.g.repo));
  return mine.map((p) => (p.tree && !mains.has(p.g?.repo) ? { ...p, tree: null } : p));
}
