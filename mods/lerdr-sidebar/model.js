// Pure helpers shared by the Lerdr mods: pane titles, list positions for the
// sliding selections, and the notification inbox. No imports, so it runs in
// Herdr mods and in `node --test`. Each mod folder carries its own copy.

export function shortFolder(cwd, home) {
  if (!cwd) return "";
  if (cwd === home) return "~";
  return cwd.startsWith(home + "/") ? "~" + cwd.slice(home.length) : cwd;
}

export function paneTitle(pane, home) {
  if (!pane) return "";
  if (pane.name) return pane.name;
  const program = pane.program;
  if (pane.terminal && (program?.agent || pane.status)) return pane.title || program?.name || "";
  if (pane.terminal && program) {
    const where = shortFolder(pane.cwd, home);
    return where ? `${program.name} ${where}` : program.name;
  }
  return pane.title || "";
}

// The tab `by` places from the shown one (1 or -1). null: there is none that way.
export function tabBeside(tabs, by) {
  const at = tabs?.findIndex((tab) => tab.active) ?? -1;
  return at < 0 ? null : tabs[at + by]?.id ?? null;
}

// Where the selected item of a list sits: the sum of the sizes before it, plus the
// gap between items (a row's height down a list, a tab's width across the tab bar).
// null when nothing is selected, the index is out of range, or a row at or above
// it has no known height (then the list keeps a static highlight).
export function stackTop(heights, index, gap = 0) {
  if (index < 0 || index >= heights.length) return null;
  let top = 0;
  for (let i = 0; i < index; i++) {
    if (typeof heights[i] !== "number") return null;
    top += heights[i] + gap;
  }
  return typeof heights[index] === "number" ? { top, height: heights[index] } : null;
}

// The in-app inbox: the latest notifications, newest first, at most `max`.
export function inboxAdd(list, note, now, max = 50) {
  const entry = {
    id: `${now}-${note.title ?? ""}`,
    title: note.title ?? "",
    body: note.body ?? "",
    level: note.level ?? "info",
    action: note.action ?? null,
    who: note.who ?? null, // the agent's name when it was posted
    space: note.space ?? null, // and its space's id
    at: now,
  };
  return [entry, ...(Array.isArray(list) ? list : [])].slice(0, max);
}

// An entry's age, short: "now", "2m", "3h", "1d".
export function ago(ms) {
  if (ms < 60_000) return "now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`;
  return `${Math.floor(ms / 86_400_000)}d`;
}

// Focus follows the pointer: which pane is under `point`? Herdr tells mods no
// pane positions, so each pane header reports its own line {x, y, w}. The pane
// is the one whose line spans the point sideways and sits lowest above it.
// `ids` are the panes on screen; lines of any other pane are ignored.
export function paneUnder(rects, ids, point) {
  let found = null;
  for (const id of ids) {
    const r = rects?.[id];
    if (!r || point.x < r.x || point.x >= r.x + r.w || point.y < r.y) continue;
    if (!found || r.y > rects[found].y) found = id;
  }
  return found;
}

// Which rows of a list have just appeared? `known` is what the caller has already
// seen settle (null until the list first has rows: nothing animates on start).
// A row stays fresh until the caller adds it to `known`; one that left is
// forgotten.
export function arrivals(known, ids) {
  if (!known) return { known: ids.length ? new Set(ids) : null, fresh: [] };
  return { known: new Set(ids.filter((id) => known.has(id))), fresh: ids.filter((id) => !known.has(id)) };
}

// The sidebar's width on its way from one value to another, at progress p (0..1),
// eased at both ends (cubic), in whole pixels.
export function slideWidth(from, to, p) {
  const t = Math.min(1, Math.max(0, p));
  const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return Math.round(from + (to - from) * eased);
}

// Where a note comes from. Herdr's agent notes carry "space / tab" as their body;
// anything else is grouped under "Other" with its body as the detail.
export function noteWhere(note) {
  const place = note.action?.name === "agent.focus" ? /^(.+) \/ (.+)$/.exec(note.body ?? "") : null;
  if (!place) return { group: "Other", detail: note.body ?? "" };
  return { group: place[1], detail: /^\d+$/.test(place[2]) ? `tab ${place[2]}` : place[2] };
}

const terminalOf = (note) => (note.action?.name === "agent.focus" ? note.action.args?.terminal : null);

// A note about a terminal that has closed since: there is nowhere to go.
export function isGone(note, terminals) {
  const terminal = terminalOf(note);
  return Boolean(terminal) && !(terminals ?? []).some((t) => t.address === terminal);
}

export function inboxRemove(list, ...ids) {
  return (Array.isArray(list) ? list : []).filter((e) => !ids.includes(e.id));
}

// What a waiting agent asks, read from its screen (`hc read`): the question, what
// stands above it (the command it wants to run), and its numbered choices (Claude Code's and Codex's
// prompts: "❯ 1. Yes"). The choices count only when they are the last thing on
// screen; numbers further up are ordinary text. Without choices the question is
// the last line above the agent's input box.
// `about` is everything the question is about, to tell two questions with the same
// words apart: the whole prompt, from the line drawn across the screen above it, or
// all there is when no line shows where it starts. The agent's own text is indented,
// so a line of dashes in a command doesn't count.
//
// `tab` says why it can only be answered in its own tab, else null:
// "menu": there is something to pick, without numbers. Text and Enter would pick
//   whatever is marked. So a reply is only offered at an empty prompt or in an input box.
// "long": the prompt starts above the screen and the history wasn't given (`complete`
//   false), so what it would allow can't be told.
const BOX = /^[\s─━═╌╍┄┅┈┉│┃╭╮╰╯┌┐└┘├┤┬┴┼_=·•-]*$/;
const OPTION = /^\s*(?:[❯›>▶]\s*)?(\d{1,2})[.)]\s+(.+?)\s*$/;
const DASHED = /^\s*[╌╍┄┅┈┉]{20,}\s*$/; // drawn around a command or a diff, inside the prompt
const RULE = /^[╭┌]?[─━]{20,}/;
const SHOWN = 6; // lines of a prompt shown above its question
const PROMPT = /^\s*[❯›>](?:\s|$)/;
const PICK = /\b(?:enter|return|space) to (?:confirm|select|choose)/i;
const CODEX = /^ {0,2}Would you like to .*\?\s*$/; // its prompts start with this
const HINT = /for shortcuts|to confirm|to navigate|to select|Esc to|esc to|⏵⏵|auto mode/;
export function askOf(text, { complete = true } = {}) {
  const raw = String(text ?? "").split("\n");
  const lines = raw.map((l) => l.replace(/^\s*[│┃]\s?/, "").replace(/\s*[│┃]\s*$/, "").trimEnd());
  const meaningful = (l) => l.trim() !== "" && !BOX.test(l);
  const line = (l) => l.trim().replace(/^[⏺●☐✻]\s*/, "");
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (OPTION.test(lines[i])) { end = i; break; }
    if (meaningful(lines[i]) && !HINT.test(lines[i]) && (/\?\s*$/.test(lines[i]) || !PROMPT.test(lines[i]))) break;
  }
  let start = -1;
  for (let i = end; i >= 0 && i > end - 40; i--) {
    const m = OPTION.exec(lines[i]);
    if (m?.[1] === "1") { start = i; break; }
  }
  const options = [];
  if (start >= 0) {
    for (let i = start; i <= end; i++) {
      const m = OPTION.exec(lines[i]);
      if (m && Number(m[1]) === options.length + 1) options.push({ key: m[1], label: m[2] });
    }
  }
  // Where the question is looked for: above the choices, or above the input box.
  let top = start >= 0 ? start : lines.length;
  if (start < 0) {
    for (let i = lines.length - 1; i >= 0; i--) if (PROMPT.test(lines[i])) { top = i; break; }
  }
  const says = (l) => meaningful(l) && !HINT.test(l);
  let asked = top - 1;
  while (asked >= 0 && !says(lines[asked])) asked--;
  let from = asked;
  while (from >= 0 && !RULE.test(raw[from])) from--;
  let tab = null;
  if (options.length) {
    // Without a line, the prompt is all there when something else stands above it: that
    // starts at the edge, while a prompt's own lines are indented.
    const over = raw.slice(0, Math.max(asked, 0));
    const whole = complete || from >= 0 || over.some((l) => CODEX.test(l))
      || (/^\s/.test(raw[asked] ?? "") && over.some((l) => /^\S/.test(l) && !BOX.test(l)));
    if (!whole) tab = "long";
  } else {
    const edge = (l) => Boolean(l?.trim()) && BOX.test(l);
    const free = top < lines.length && (/^\s*[❯›>]\s*$/.test(lines[top]) || (edge(raw[top - 1]) && edge(raw[top + 1])));
    if (!free || lines.slice(top).some((l) => PICK.test(l))) tab = "menu";
  }
  // Over a menu the question may have an explanation under it.
  let asks = asked;
  if (tab === "menu") for (let i = asked; i > from; i--) if (/\?\s*$/.test(lines[i])) { asks = i; break; }
  const above = lines.slice(from + 1, asked + 1).filter((l, i) => from + 1 + i !== asks && says(l)).map(line);
  const context = from < 0 ? above.slice(-2)
    : gist(above, raw.slice(from + 1, asked).some((l) => DASHED.test(l)));
  return { question: asks >= 0 ? line(lines[asks]) : "", context, options: tab ? [] : options, about: lines.slice(from + 1, top).join("\n"), tab };
}

// A prompt's lines, at most SHOWN: the first ones, but of an edit the lines it changes.
function gist(above, dashed) {
  if (above.length <= SHOWN) return above;
  const changes = (l) => /^\d+\s*[-+]/.test(l) || (dashed && /^[-+]/.test(l));
  let shown = above.slice(0, SHOWN - 1);
  if (!/command/i.test(above[0]) && above.some(changes)) {
    const code = above.findIndex((l) => /^\d+\s/.test(l) || changes(l));
    shown = [...above.slice(0, Math.min(code, 2)), ...above.filter(changes)].slice(0, SHOWN - 1);
  }
  return [...shown, `… ${above.length - shown.length} more lines`];
}

// The buttons installed mods declare in their mod.json (the convention of the
// "Mod buttons" layout): { "button": { "label", "icon"?, "opens"?: "panel" | "tab",
// "order"? } }. `scan` is one "<mod folder>\t<mod.json>" line per mod.
export function modButtons(scan) {
  const out = [];
  for (const row of String(scan ?? "").split("\n")) {
    const tab = row.indexOf("\t");
    const mod = row.slice(0, tab);
    if (tab < 1 || !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(mod)) continue;
    let b;
    try { b = JSON.parse(row.slice(tab + 1))?.button; } catch { continue; }
    if (!b || typeof b.label !== "string" || !b.label.trim()) continue;
    const icon = typeof b.icon === "string" && /^[\w-]+(\/[\w-]+)*\.svg$/.test(b.icon) ? `mods/${mod}/${b.icon}` : null;
    out.push({ mod, label: b.label.trim(), icon, opens: b.opens === "tab" ? "tab" : "panel", order: Number.isFinite(b.order) ? b.order : 100 });
  }
  return out.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

// The layout with one panel-body block ("panel-<mod>") per button that opens in
// the side panel, and none for mods that no longer declare one. null: no change.
export function panelBlocks(tree, buttons) {
  const next = JSON.parse(JSON.stringify(tree));
  const find = (node) => node?.id === "panel-body" ? node : (node?.children ?? []).map(find).find(Boolean);
  const body = find(next);
  if (!body) return null;
  const want = buttons.filter((b) => b.opens === "panel").map((b) => b.mod);
  const kids = body.children ?? [];
  const kept = kids.filter((c) => !c.id?.startsWith("panel-") || want.includes(c.id.slice(6)));
  const added = want.filter((m) => !kept.some((c) => c.id === `panel-${m}`))
    .map((m) => ({ id: `panel-${m}`, type: "block", content: { mod: m, props: { slot: "panel" } } }));
  if (kept.length === kids.length && !added.length) return null;
  body.children = [...kept, ...added];
  if (!body.children.some((c) => c.id === body.active)) body.active = body.children[0]?.id;
  return next;
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
export const cleanTitle = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// An agent's name for a person: its live title, else its tab's, else its program's.
export function agentName(a) {
  const live = cleanTitle(a?.title);
  if (live && live !== a.address && !live.endsWith(`/${a.address}`)) return live;
  return a?.tab_name || a?.program?.name || a?.address || "";
}

// What wants the person, as Herdr itself keeps it: an agent waiting on them
// (blocked), and one that finished while they weren't looking (done; Herdr
// turns it idle once they look, on any client). Newest first.
export function attention(agents) {
  const newest = (a, b) => (b.since ?? 0) - (a.since ?? 0);
  const list = Array.isArray(agents) ? agents : [];
  const blocked = list.filter((a) => a.status === "blocked").sort(newest);
  const done = list.filter((a) => a.status === "done" && !a.focused).sort(newest);
  return { blocked, done, count: blocked.length + done.length };
}

// Editors in the order to offer them: the ones used last first, newest first,
// then the rest in the catalog's order.
export function editorOrder(found, recent) {
  const rank = (e) => { const i = (recent ?? []).indexOf(e.id); return i < 0 ? Infinity : i; };
  return (found ?? []).map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map((x) => x.e);
}

// The agents in the order they were last looked at, newest first: `now` moves
// to the front, and agents that have closed drop out.
export function recentAgents(prev, now, live) {
  const alive = new Set(live ?? []);
  return [now, ...(Array.isArray(prev) ? prev : []).filter((a) => a !== now && alive.has(a))].filter((a) => alive.has(a));
}

// The switcher's list: agents by when they were last looked at, then the ones
// never looked at in their sidebar order. It opens on the second (the one before).
export function switcherOrder(agents, recent) {
  const rank = (a) => { const i = (recent ?? []).indexOf(a.address); return i < 0 ? Infinity : i; };
  return (agents ?? []).map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map((x) => x.a);
}

// Closed tabs, for cmd-shift-t. What each tab is now: its space, name, folder
// and first terminal, the program in it, and a Claude Code agent's exact session
// (sessions: terminal address -> session id), so it can come back as it was.
export function tabSnapshot(spaces, panes, agents, sessions) {
  const snap = new Map();
  for (const s of spaces ?? []) {
    for (const tab of s.tabs ?? []) {
      const terms = (panes ?? []).filter((p) => p.tab === tab.id && p.terminal);
      const agent = (agents ?? []).find((a) => a.tab === tab.id);
      const lead = agent ? terms.find((p) => p.terminal === agent.address) ?? terms[0] : terms[0];
      snap.set(tab.id, {
        tab: tab.id, space: s.id, space_name: s.name, machine: s.machine ?? null,
        name: tab.name, named: Boolean(tab.named), folder: lead?.cwd || s.folder || null,
        terminals: terms.map((p) => p.terminal),
        program: agent?.app || agent?.program?.key || null, agent: agent ? cleanTitle(agent.title) || agent.program?.name || null : null,
        session: agent ? sessions?.get?.(agent.address) ?? null : null,
      });
    }
  }
  return snap;
}

// The tabs that were there before and are gone now, with none of their
// terminals still running (a tab moved or put away isn't closed). A whole space
// gone from another machine is that machine going quiet, not a close.
export function goneTabs(before, after, live, spaces) {
  const running = new Set(live ?? []);
  const here = new Set((spaces ?? []).map((s) => s.id));
  return [...(before?.values?.() ?? [])].filter((r) => !after.has(r.tab)
    && r.terminals.length > 0 && !r.terminals.some((t) => running.has(t))
    && (here.has(r.space) || !r.machine));
}

// What tab.new needs to bring a closed tab back: its space if it is still there,
// its folder, its name if someone named it, and a Claude Code agent resumed by
// its exact session. Anything else comes back as a shell in its folder.
export function reopenArgs(rec, spaces) {
  const space = (spaces ?? []).find((s) => s.id === rec.space);
  const args = { focus: true };
  if (space) args.space = space.id;
  if (rec.folder) args.folder = rec.folder;
  if (rec.named) args.name = rec.name;
  if (rec.session && /^claude(-code)?$/.test(rec.program ?? "")) args.argv = ["claude", "--resume", rec.session];
  return args;
}

// Claude Code keeps a folder's conversations in ~/.claude/projects/<folder>,
// the folder's path with every character but letters and digits made "-".
export const claudeProject = (folder) => String(folder ?? "").replace(/[^A-Za-z0-9]/g, "-");

// The sessions script's lines ("<folder>\t<id>\t<modified s>\t<title>") as rows,
// newest first, one per session.
export function sessionRows(text) {
  const seen = new Map();
  for (const line of String(text ?? "").split("\n")) {
    const [folder, id, at, ...rest] = line.split("\t");
    if (!folder || !/^[0-9a-f-]{8,}$/i.test(id ?? "") || !Number(at)) continue;
    const title = rest.join("\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim();
    const row = { folder, id, at: Number(at) * 1000, title };
    if (!seen.has(id) || seen.get(id).at < row.at) seen.set(id, row);
  }
  return [...seen.values()].sort((a, b) => b.at - a.at);
}

// A note's name in the notes window: its first line, else its number.
export function noteLabel(text, i) {
  const first = String(text ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return first ? (first.length > 24 ? `${first.slice(0, 23)}…` : first) : `Note ${i + 1}`;
}

// ---- lerdr ----

// The most urgent of some states, null for none.
const URGENCY = { blocked: 4, error: 4, done: 3, working: 2, idle: 1 };
export const urgencyOf = (status) => URGENCY[status] ?? 0;
export function topStatus(statuses) {
  return statuses.reduce((top, s) => (urgencyOf(s) > urgencyOf(top) ? s : top), null);
}

// The sidebar is one flat list of rows: { key, kind, height, gap, hidden?, on? }.
// `gap` is the space above a row. A folded row stays in the list as `hidden`, so
// it can close with motion. `kids(address)` gives an agent's helpers in tree
// order, `folded` holds the ids of folded spaces, sections and agents.
export const ROWS = { space: 28, agent: 28, helper: 26, section: 30, machine: 28 };

function agentWith(a, { kids, folded, where = false, hidden = false }) {
  const helpers = kids(a.address);
  return [
    { key: `agent-${a.address}`, kind: "agent", height: ROWS.agent, gap: 0, agent: a, helpers, where, hidden, on: a.focused && !hidden },
    ...(a.status === "blocked" ? [{ key: `ask-${a.address}`, kind: "ask", height: null, gap: 0, agent: a, hidden }] : []),
    ...helpers.map((h) => ({ key: `helper-${h.t.address}`, kind: "helper", height: ROWS.helper, gap: 0, helper: h, parent: a,
      hidden: hidden || folded.has(a.address) })),
  ];
}
const seen = (a, idle) => idle || a.status !== "idle" || a.focused;

// Nested: each space, and under it its agents. `places` are the spaces in order,
// as { w, tree } (tree: a worktree under its main checkout).
export function spaceRows({ places, agents, kids, folded, idle }) {
  const rows = [];
  let loose = false; // did the space above show anything under it?
  for (const p of places) {
    const all = agents.filter((a) => a.space === p.w.id);
    const mine = all.filter((a) => !a.pinned && seen(a, idle));
    const open = !folded.has(p.w.id);
    const under = open && mine.length > 0;
    rows.push({
      key: `space-${p.w.id}`, kind: "space", height: ROWS.space, gap: rows.length && (loose || under) ? 10 : 0,
      place: p, open, count: mine.length, top: open ? null : topStatus(mine.map((a) => a.status)),
      on: Boolean(p.w.active) && !all.some((a) => a.focused && (a.pinned || open)),
    });
    for (const a of mine) rows.push(...agentWith(a, { kids, folded, hidden: !open }));
    loose = under;
  }
  return rows;
}

const sectionRow = (id, label, open, members, more = {}) => ({
  key: `section-${id}`, kind: "section", id, label, height: ROWS.section, gap: 0, open, count: members.length,
  top: open ? null : topStatus(members.map((a) => a.status)), ...more,
});

export function pinnedRows({ agents, kids, folded }) {
  const pinned = agents.filter((a) => a.pinned);
  if (!pinned.length) return [];
  const open = !folded.has("pinned");
  return [sectionRow("pinned", "Pinned", open, pinned), ...pinned.flatMap((a) => agentWith(a, { kids, folded, where: true, hidden: !open }))];
}

// Separate: the agents on their own, by priority or by space. A parent takes the
// place of its most urgent helper; a helper's done is its parent's business.
const SECTIONS = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
export function agentRows({ agents, kids, folded, idle, sort, since }) {
  const byPriority = sort !== "grouped";
  const rank = new Map(agents.map((a) => [a.address, Math.max(urgencyOf(a.status) || 1,
    ...kids(a.address).map((h) => urgencyOf(h.t.status === "done" ? "idle" : h.t.status)))]));
  let list = agents.filter((a) => !a.pinned && seen(a, idle));
  if (byPriority) list = list.map((a, i) => ({ a, i }))
    .sort((x, y) => rank.get(y.a.address) - rank.get(x.a.address) || since(y.a) - since(x.a) || x.i - y.i).map((x) => x.a);
  const groups = new Map();
  for (const a of list) {
    const id = byPriority ? String(rank.get(a.address)) : a.space;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(a);
  }
  const rows = [];
  for (const [id, members] of groups) {
    const open = !folded.has(id);
    rows.push(sectionRow(id, byPriority ? SECTIONS[id] : members[0].space_name ?? "", open, members),
      ...members.flatMap((a) => agentWith(a, { kids, folded, where: byPriority, hidden: !open })));
  }
  return [...pinnedRows({ agents, kids, folded }), ...rows];
}

// Where the selected row sits: { index, top, height }. null when nothing is
// selected or a row above it has no known height yet.
export function rowSpot(rows) {
  let top = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.hidden) continue;
    if (r.on) return typeof r.height === "number" ? { index: i, top: top + r.gap, height: r.height } : null;
    if (typeof r.height !== "number") return null;
    top += r.gap + r.height;
  }
  return null;
}

// What `git diff --shortstat` and the count of new files' lines say (dev/git.js),
// as { add, del }; null when there is nothing to show.
export function diffStat(text) {
  const n = (re) => Number(re.exec(String(text ?? ""))?.[1] ?? 0);
  const add = n(/(\d+) insertions?\(\+\)/) + n(/untracked (\d+)/), del = n(/(\d+) deletions?\(-\)/);
  return add || del ? { add, del } : null;
}

// What an earlier note says happened, without the program's name: Herdr's two
// about agents ("Claude Code finished"), else null.
export const noteState = (note) => (/ finished$/i.test(note.title ?? "") ? "done" : / needs you$/i.test(note.title ?? "") ? "blocked" : null);

// The inbox, one row for each agent: those that wait, those that finished unseen,
// then earlier notes, an agent's all in one row. They are sorted by workspace and
// in it by space; whoever has something waiting comes first.
//   rows: a heading, { head, count, group? }, then its rows: { agent, w, place } or
//     { note, notes, live, w, place }. `note` is the newest of `notes`, `live` its
//     agent if it still runs, `w` the space, `place` the space's name when the
//     heading doesn't say it. Headings name the level below the one looked at:
//     workspaces, or the spaces of one, or nothing for a single space.
//   scopes: what the view can be narrowed to, in order, [] when there is no choice:
//     { id: null } for all, { id, group, count }, { id, space, count, parent? }.
//     A workspace's spaces follow it when it has several here.
//   scope: the one in effect; one that has emptied falls back to its workspace, or all.
// `keep(row, space)`: the search.
export function inboxRows({ agents, notes, spaces = [], groups = null, groupOf = () => null, scope = null, keep = () => true }) {
  const { blocked, done } = attention(agents);
  const above = new Set([...blocked, ...done].map((a) => a.address)), list = groups?.list ?? [];
  const spaceOf = (note, live) => spaces.find((w) => w.id === (live?.space ?? note.space)) ?? spaces.find((w) => w.name === noteWhere(note).group) ?? null;
  const same = new Map(); // an agent's notes, newest first
  for (const note of (Array.isArray(notes) ? notes : [])) {
    if (above.has(terminalOf(note))) continue;
    const key = terminalOf(note) ? `${terminalOf(note)} ${noteWhere(note).group}` : note.id;
    same.set(key, [...(same.get(key) ?? []), note]);
  }
  const items = [
    ...[...blocked, ...done].map((agent) => ({ agent, w: spaces.find((w) => w.id === agent.space) ?? null })),
    ...[...same.values()].map((all) => {
      const live = agents.find((a) => a.address === terminalOf(all[0])) ?? null;
      return { note: all[0], notes: all, live, w: spaceOf(all[0], live) };
    }),
  ].filter((r) => keep(r, r.w));
  // Buckets in the order met, which is by urgency; what has no space goes last.
  const bucket = (all, key) => [...all.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map())].sort((a, b) => Number(a[0] === null) - Number(b[0] === null));
  const parts = bucket(items, (r) => (r.w && list.find((g) => g.id === groupOf(r.w.id))?.id) ?? null)
    .map(([id, mine]) => ({ id: `group-${id}`, group: list.find((g) => g.id === id) ?? null, count: mine.length,
      places: bucket(mine, (r) => r.w?.id ?? null).map(([space, rows]) => ({ id: `space-${space}`, space: rows[0].w, rows, count: rows.length })) }));
  const named = parts.filter((p) => p.group), scopes = [{ id: null, count: items.length }];
  const add = (places, parent) => { for (const p of places) if (p.space) scopes.push({ id: p.id, space: p.space, count: p.count, ...(parent ? { parent } : {}) }); };
  if (named.length > 1) for (const p of named) {
    scopes.push({ id: p.id, group: p.group, count: p.count });
    if (p.places.length > 1) add(p.places, p.id);
  } else add(parts.flatMap((p) => p.places));
  const at = scopes.length > 2 ? scopes.find((s) => s.id === scope) ?? scopes.find((s) => s.group && s.id === `group-${groupOf(String(scope).slice(6))}`) ?? scopes[0] : scopes[0];
  const bySpace = (places) => places.flatMap((p) => [{ head: p.space?.name ?? "Other", count: p.count }, ...p.rows.map((r) => ({ ...r, place: "" }))]);
  const rows = at.space ? parts.flatMap((p) => p.places).find((p) => p.id === at.id).rows.map((r) => ({ ...r, place: "" }))
    : at.group ? bySpace(parts.find((p) => p.id === at.id).places)
      : !named.length ? bySpace(parts.flatMap((p) => p.places))
        : parts.flatMap((p) => [{ head: p.group?.name ?? "Other", count: p.count, ...(p.group ? { group: p.group } : {}) },
          ...p.places.flatMap((x) => x.rows.map((r) => ({ ...r, place: x.space?.name ?? "" })))]);
  return { rows, scopes: scopes.length > 2 ? scopes : [], scope: at.id };
}

// An agent's row label: the name someone gave its pane or its tab, else its live
// title when that says something, else its program. `many`: its tab holds more
// than one agent, so the tab's name is not its own.
export function agentLabel(a, tab, many = false) {
  const program = a.program?.name ?? "";
  if (a.pane_name) return a.pane_name;
  if (tab?.named && !many && tab.name !== program) return tab.name;
  const live = cleanTitle(a.title);
  // A path title ("~/code/app") only repeats the folder; cleanTitle strips its lead, so test the raw one.
  const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && !path && live !== a.address && !live.endsWith(`/${a.address}`) && !live.includes("@")
    && live.toLowerCase() !== program.toLowerCase() && live.toLowerCase() !== a.program?.key;
  return telling ? live : program || a.address;
}

// What a tab shows of its agents, in the split's order: `lead`, the one it goes by
// (with the keyboard, else the one last used there, `last` its address, else the
// first), an icon for each up to three, the lead's always among them, and how many `more`.
const ICONS = 3;
export function tabAgents(list, last) {
  const lead = list.find((a) => a.focused) ?? list.find((a) => a.address === last) ?? list[0];
  const icons = list.slice(0, ICONS);
  if (lead && !icons.includes(lead)) icons[ICONS - 1] = lead;
  return { lead, icons, more: list.length - icons.length };
}

// A tab's label when it holds agents. The name someone gave a tab with several is
// the tab's, so it goes before theirs.
export function tabLabel(tab, list, lead) {
  const many = list.length > 1;
  if (many && tab.named && !list.some((a) => a.program?.name === tab.name)) return tab.name;
  return agentLabel(lead, tab, many);
}

// Text as a search compares it: no case and no accents, so "kisisel" finds "Kişisel".
export const plain = (text) => String(text ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i");

// What a filter lets through: every word of it is somewhere in the texts.
export function finder(filter) {
  const words = plain(filter).split(/\s+/).filter(Boolean);
  return (...texts) => {
    const all = plain(texts.filter(Boolean).join(" "));
    return words.every((w) => all.includes(w));
  };
}

// Does the filter begin a word of this name? "ho" does in "My home", "ome" doesn't.
export function names(filter, name) {
  const f = plain(filter).trim(), n = plain(name);
  if (!f) return false;
  for (let at = n.indexOf(f); at >= 0; at = n.indexOf(f, at + 1)) if (at === 0 || !/[\p{L}\p{N}]/u.test(n[at - 1])) return true;
  return false;
}

// Go to's commands for a filter. Those where each word of it begins a word come
// first: "new w" is New workspace, though "New tab" has a w too.
export function commandRows(commands, filter) {
  const has = finder(filter), words = plain(filter).split(/\s+/).filter(Boolean);
  const loose = (c) => Number(!words.every((w) => names(w, `${c.make} ${c.words ?? ""}`)));
  return commands.filter((c) => has(c.make, c.words)).sort((a, b) => loose(a) - loose(b));
}

// Go to's rows: agents by state, the workspaces, then every space's other tabs
// under its name. A filter looks at the workspace, the space, the tab, the agent
// and its program; a workspace or a space it names comes first, so that Enter
// goes there. `groups`: the state of groups.js; `groupOf(space id)`: its group's
// id. `tabName(tab, space)` names a tab that has no agent. Heads are
// { head, space?, side? }: side names the workspace of a space that isn't in the
// shown one.
const STATES = [["blocked", "Needs you"], ["working", "Working"], ["done", "Done"], ["idle", "Idle"]];
export function gotoRows({ spaces, agents, labelOf, tabName, filter = "", groups = null, groupOf = () => null }) {
  const f = filter.trim(), has = finder(filter), list = groups?.list ?? [];
  const tabs = new Map(spaces.flatMap((w) => w.tabs.map((tab) => [tab.id, { tab, w }])));
  const group = (space) => list.find((g) => g.id === groupOf(space)), near = (w) => !list.length || groupOf(w.id) === groups.at;
  const out = [];
  const part = (head, rows) => { if (rows.length) out.push(head, ...rows); };
  const places = (keep) => part({ head: "Workspaces" }, list.filter(keep).map((g) => ({ key: `group-${g.id}`, group: g, here: g.id === groups.at, spaces: spaces.filter((w) => groupOf(w.id) === g.id) })));
  if (f) {
    places((g) => names(f, g.name));
    part({ head: "Spaces" }, spaces.filter((w) => names(f, w.name)).map((w) => ({ key: `space-${w.id}`, whole: true, w, tab: w.tabs.find((tab) => tab.active) ?? w.tabs[0], name: w.name, side: near(w) ? "" : group(w.id)?.name ?? "" })));
  }
  for (const [status, head] of STATES) part({ head }, agents
    .filter((a) => (a.status === "error" ? "blocked" : a.status ?? "idle") === status && has(group(a.space)?.name, a.space_name, a.tab_name, labelOf(a), a.program?.name))
    .map((agent) => ({ key: `agent-${agent.address}`, agent, ...tabs.get(agent.tab) })));
  if (!f && list.length > 1) places(() => true);
  const taken = new Set(agents.map((a) => a.tab)), rank = (w) => (w.active ? 2 : 0) + (near(w) ? 1 : 0);
  for (const w of [...spaces].sort((a, b) => rank(b) - rank(a))) part({ head: w.name, space: w, side: near(w) ? "" : group(w.id)?.name ?? "" }, w.tabs
    .filter((tab) => !taken.has(tab.id)).map((tab) => ({ key: `tab-${tab.id}`, tab, w, name: tabName(tab, w) }))
    .filter((r) => has(group(w.id)?.name, w.name, r.tab.name, r.name)));
  return out;
}

// The end of a terminal's text: its last lines with something on them, blank
// runs shortened, at most `max`.
export function tailOf(text, max = 18) {
  const lines = String(text ?? "").split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines.filter((l, i) => l || lines[i - 1]).slice(-max);
}
