// lerdr's bottom strip: where the space is, the agents' plan limits, the palette's key. It also
// keeps the closed tabs, the notes window and each Claude session's id. After Herdr's
// workspace-status (Apache-2.0).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, run, window, keys, readTextFile, appHome, checking, openOverlay, props, panes, agents, terminals, shared, setShared, nextCommand, notify, hc, exec, layoutOptions, closeOverlay, settings } from "herdr";
import { ago, tabSnapshot, goneTabs, reopenArgs } from "./model.js";
import { look, icon } from "./look.js";
import { menuClosed, opens, over } from "./menus.js";
import { popupHeight, newerLimits, claudeLimits, readCodex, readAntigravity, groupLimits, tightest, askDue } from "./limits.js";

// "4h 12m", "35m": how long until a limit's window starts over.
const until = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000)), h = Math.round(m / 60);
  return m >= 1440 ? `${Math.floor(h / 24)}d ${h % 24}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

// "12:40", or "Thu 20:00" when it isn't today.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const clock = (ms, now) => {
  const d = new Date(ms), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return new Date(now).toDateString() === d.toDateString() ? hm : `${DAYS[d.getDay()]} ${hm}`;
};
const METER = 34; // the strip's small bar
const BAR = 268; // the popup's width less its padding
const OLD = 2 * 3600000; // an answer older than this says nothing about now

// Codex tells its limits over its app server, a program that talks on stdin. It stops
// when that ends, so it is held open until the answer had time to come.
const CODEX = `{ printf '%s\\n' '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"lerdr","version":"1"}}}' '{"method":"initialized"}' '{"id":2,"method":"account/rateLimits/read"}'; sleep 10; } | codex app-server 2>/dev/null | sed -n '/"id":2[,}]/{p;q;}'`;
const TOOLS = [
  { id: "claude", name: "Claude", icon: "icons/claude.svg", on: (o) => o.claude_limits !== false },
  { id: "codex", name: "Codex", icon: icon("codex"), on: (o) => o.codex_limits === true, app: /^codex/, read: readCodex, ask: ["sh", ["-c", CODEX], { timeout: 30000 }] },
  { id: "antigravity", name: "Antigravity", icon: icon("antigravity"), on: (o) => o.antigravity_limits === true, app: /^(agy|antigravity)/, read: readAntigravity, ask: ["agy", ["usage", "--json"], { timeout: 30000 }] },
];

// Each running Claude Code's exact session: Claude Code keeps one record per
// process in ~/.claude/sessions/<pid>.json. A record belongs to the terminal
// whose shell (a pid given) the process runs under. Prints "<shell pid> <session>".
const SESSIONS = `cd "$HOME/.claude/sessions" 2>/dev/null || exit 0
tree=$(ps -Ao pid=,ppid=)
for f in *.json; do
  p=\${f%.json}; case $p in ''|*[!0-9]*) continue;; esac
  sid=$(sed -n 's/.*"sessionId":"\\([^"]*\\)".*/\\1/p' "$f"); [ -n "$sid" ] || continue
  q=$p; n=0
  while [ -n "$q" ] && [ "$q" != 1 ] && [ $n -lt 16 ]; do
    for t in "$@"; do [ "$q" = "$t" ] && echo "$t $sid"; done
    q=$(echo "$tree" | awk -v p="$q" '$1==p{print $2; exit}'); n=$((n+1))
  done
done
exit 0`;
const LIMITS = "lerdr.limits";
const OVER = 8; // the popup over its button
const CLOSED = "merdr.closed"; // newest first, at most 20

export default class WorkspaceStatus extends View {
  // Claude Code's plan limits, as its status line last saw them (written
  // by claude-usage.sh in this folder; see the README). Read every 30 s.
  init(_props, cx) {
    this.usage = null;
    if (checking()) return;
    const strip = !props()?.quota && !props()?.overlay;
    if (strip && !shared(LIMITS)) try { setShared(LIMITS, JSON.parse(localStorage.getItem("limits") ?? "{}") ?? {}); } catch {}
    const read = async (cx) => {
      const text = await readTextFile(`${appHome()}/data/merdr/claude-usage.json`).catch(() => null);
      try { this.usage = text ? JSON.parse(text) : null; } catch { this.usage = null; }
      if (strip) this.learnClaude();
      cx.notify();
    };
    cx.spawn(read);
    cx.timer.every(30000, read);
    // the bar (not its popup) keeps the closed tabs, and cmd-shift-t
    // ("lerdr-status.reopen") brings the last one back.
    if (!strip) return;
    this.working = {}; // agent kind -> how many are at work
    this.ended = {}; // agent kind -> one ended a turn since it was last asked
    cx.timer.every(2000, (cx) => this.askLimits(cx));
    this.snap = null;
    this.sessions = new Map(); // terminal -> Claude Code session id
    this.pids = new Map(); // terminal -> its shell's pid
    cx.timer.every(2000, () => this.watchTabs());
    cx.timer.every(10000, (cx) => cx.spawn(() => this.readSessions()));
    cx.spawn(() => this.readSessions());
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "reopen") this.reopen();
        else if (c === "notes") this.toggleNotes();
        cx.notify();
      }
    });
  }

  watchTabs() {
    const all = spaces();
    const snap = tabSnapshot(all, panes(), agents(), this.sessions);
    if (this.snap) {
      const gone = goneTabs(this.snap, snap, terminals().map((t) => t.address), all);
      if (gone.length) {
        const at = Date.now();
        setShared(CLOSED, [...gone.map((r) => ({ ...r, at })), ...(shared(CLOSED) ?? [])].slice(0, 20));
      }
    }
    this.snap = snap;
  }

  // Which Claude Code session each local Claude agent runs.
  async readSessions() {
    const claude = agents().filter((a) => /^claude(-code)?$/.test(a.app || a.program?.key || ""));
    if (!claude.length) return;
    for (const a of claude) {
      if (this.pids.has(a.address)) continue;
      const r = await hc(["get", a.address]).catch(() => null);
      try { const pid = JSON.parse(r?.stdout ?? "{}").pid; if (pid) this.pids.set(a.address, String(pid)); } catch {}
    }
    const byPid = new Map(claude.filter((a) => this.pids.has(a.address)).map((a) => [this.pids.get(a.address), a.address]));
    if (!byPid.size) return;
    const r = await exec("sh", ["-c", SESSIONS, "sh", ...byPid.keys()]).catch(() => null);
    const next = new Map();
    for (const line of (r?.stdout ?? "").split("\n")) {
      const [pid, sid] = line.trim().split(/\s+/);
      if (byPid.has(pid) && sid) next.set(byPid.get(pid), sid);
    }
    this.sessions = next;
    // The sessions list (lerdr-sessions) shows which are running, and goes to them.
    const flat = Object.fromEntries(next);
    if (JSON.stringify(flat) !== JSON.stringify(shared("merdr.claude.sessions") ?? {})) setShared("merdr.claude.sessions", flat);
  }

  // The notes window (lerdr-notes) opens and closes on cmd-shift-n. It keeps
  // its own id in shared "merdr.notes.overlay" while it is open.
  toggleNotes() {
    const id = shared("merdr.notes.overlay");
    if (id) { closeOverlay(id); setShared("merdr.notes.overlay", null); return; }
    openOverlay({ mod: "lerdr-notes", kind: "window", key: "lerdr-notes", keep: true, width: 380, height: 320, props: { notes: true } });
  }

  reopen() {
    const [rec, ...rest] = shared(CLOSED) ?? [];
    if (!rec) return notify({ title: "Nothing to reopen", body: "Tabs you close appear here.", level: "info" });
    setShared(CLOSED, rest);
    run("tab.new", reopenArgs(rec, spaces()));
  }

  // ---- plan limits ----

  // Shared "lerdr.limits", for the popup, and in the strip's localStorage for the next
  // start: { claude: what is known of its windows, codex and antigravity:
  // { at: last asked, got: last answered, groups } }.
  limits() { return shared(LIMITS) ?? {}; }

  keepLimits(id, value) {
    const all = { ...this.limits(), [id]: value };
    setShared(LIMITS, all);
    localStorage.setItem("limits", JSON.stringify(all));
  }

  learnClaude() {
    const known = this.limits().claude, next = newerLimits(known, this.usage?.input?.rate_limits);
    if (JSON.stringify(next) !== JSON.stringify(known ?? {})) this.keepLimits("claude", next);
  }

  // Codex and Antigravity are asked with their own commands, only while their switch
  // in Settings > Look is on and the window can be seen.
  askLimits(cx) {
    if (window()?.visible === false) return;
    const now = Date.now(), all = agents();
    for (const tool of TOOLS) {
      if (!tool.ask) continue;
      const working = all.filter((a) => tool.app.test(a.app || a.program?.key || "") && a.status === "working").length;
      const ended = working < (this.working[tool.id] ?? 0);
      this.working[tool.id] = working;
      if (ended) this.ended[tool.id] = true;
      if (!tool.on(layoutOptions()) || !askDue(now, this.limits()[tool.id]?.at, this.ended[tool.id])) continue;
      this.ended[tool.id] = false;
      this.keepLimits(tool.id, { ...this.limits()[tool.id], at: now });
      cx.spawn(async (cx) => {
        const r = await exec(...tool.ask).catch(() => null), groups = tool.read(r?.stdout);
        if (groups) this.keepLimits(tool.id, { at: now, got: Date.now(), groups });
        cx.notify();
      });
    }
  }

  // [{ name, limits }] as of now; none when there is nothing recent to go by.
  groups(tool, now) {
    const kept = this.limits()[tool.id];
    if (tool.id === "claude") {
      const limits = claudeLimits(kept, now);
      return limits.length ? [{ name: null, limits }] : [];
    }
    return kept?.groups && now - kept.got < OLD ? groupLimits(kept.groups, now) : [];
  }

  // What Claude's last session reported, as [label, value]; null when there was none.
  session() {
    const input = this.usage?.input;
    if (!input?.session_id) return null;
    const ctx = input.context_window, cost = Number(input.cost?.total_cost_usd), hits = Number(input.prompt_cache?.hit_ratio);
    const model = [input.model?.display_name, input.effort?.level && `${input.effort.level} effort`].filter(Boolean).join(" · ");
    return [
      model && ["Model", model],
      Number.isFinite(Number(ctx?.used_percentage)) && ["Context", `${ctx.used_percentage}% of ${ctx.context_window_size >= 1e6 ? `${ctx.context_window_size / 1e6}M` : `${Math.round(ctx.context_window_size / 1000)}k`}`],
      Number.isFinite(cost) && ["Session cost", `$${cost.toFixed(2)}`],
      Number.isFinite(hits) && ["Cache hits", `${Math.round(hits * 100)}%`],
    ].filter(Boolean);
  }

  // Over its button, so the strip stays in sight and the button can be pressed again.
  openLimits(tool, button) {
    const groups = this.groups(tool, Date.now()), rows = tool.id === "claude" ? this.session() : null;
    const tall = popupHeight(groups.map((g) => g.limits.length), rows?.length ?? null);
    openOverlay({ mod: "lerdr-status", kind: "popup", at: over(button, tall, settings()?.zoom || 1, OVER), width: 300, height: 460, props: { quota: tool.id } });
  }

  async close() { menuClosed(props()?.quota); }

  // One agent's windows in the strip. `meters`: with their small bars, when there is room.
  quota(t, tool, limits, meters) {
    const tone = (pct) => pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.muted;
    return opens(h_flex().id(`quota-${tool.id}`).flex_none().gap(meters ? 12 : 9).items_center().px(6).h(22).rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.point)).tooltip(`${tool.name} plan limits`), tool.id, (button) => this.openLimits(tool, button))
      .child(svg(tool.icon).size(13).flex_none())
      .children(limits.map((l) => h_flex().gap(meters ? 7 : 5).items_center()
        .child(div().child(l.label))
        .when(meters, (el) => el.child(div().relative().w(METER).h(4).rounded_full().bg(t.pick)
          .child(div().id(`meter-${tool.id}-${l.label}`).absolute().top(0).left(0).h(4).rounded_full().bg(tone(l.pct)).w(l.pct ? Math.max(2, METER * l.pct / 100) : 0)
            .transition("width", { duration: 300, easing: "ease-out" }))))
        .child(div().text_color(tone(l.pct)).child(`${l.pct}%`))));
  }

  quotas(t) {
    const now = Date.now(), opts = layoutOptions();
    const list = TOOLS.filter((x) => x.on(opts))
      .map((tool) => ({ tool, limits: tightest(this.groups(tool, now)) })).filter((x) => x.limits.length);
    const windows = list.reduce((n, x) => n + x.limits.length, 0);
    const meters = !this.stripW || this.stripW > 380 + list.length * 30 + windows * 110;
    return list.map((x) => this.quota(t, x.tool, x.limits, meters));
  }

  // the limits in more detail, opened from the status bar: each window's use against
  // how much of it has gone by, and when it starts over; for Claude also what its last
  // session reported.
  popup(t) {
    const now = Date.now(), tool = TOOLS.find((x) => x.id === props()?.quota) ?? TOOLS[0];
    const claude = tool.id === "claude", input = (claude && this.usage?.input) || {};
    const groups = this.groups(tool, now), at = claude ? this.usage?.at : this.limits()[tool.id]?.got;
    const tone = (pct) => pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.accent;
    const row = (label, value) => h_flex().justify_between().gap(12).text_size(12)
      .child(div().text_color(t.dim).child(label)).child(div().min_w(0).truncate().text_color(t.foreground).child(value));
    const limit = (l) => {
      const gone = Math.round(l.elapsed * 100);
      const ahead = l.pct > gone + 5;
      return v_flex().gap(6)
        .child(h_flex().justify_between().items_center()
          .child(div().text_size(12.5).font_medium().child(l.name))
          .child(div().text_size(12.5).font_semibold().text_color(l.pct >= 70 ? tone(l.pct) : t.foreground).child(`${l.pct}%`)))
        // The bar is the use; the thin mark is how much of the window has gone by.
        .child(div().relative().w(BAR).h(6).rounded_full().bg(t.pick)
          .when(l.pct > 0, (el) => el.child(div().absolute().top(0).left(0).h(6).rounded_full().bg(tone(l.pct)).w(Math.max(6, BAR * l.pct / 100))))
          .when(Boolean(l.resets), (el) => el.child(div().absolute().top(-3).left(Math.min(BAR - 2, BAR * l.elapsed)).w(2).h(12).rounded_full().bg(t.foreground).opacity(0.45))))
        .child(h_flex().justify_between().text_size(11).text_color(t.dim)
          .when(!l.resets, (el) => el.child("Starts when you next use it"))
          .when(Boolean(l.resets), (el) => el
            .child(div().text_color(ahead ? t.working : t.dim).child(ahead ? `Ahead: ${gone}% of time gone` : `${gone}% of time gone`))
            .child(div().flex_none().child(`resets ${clock(l.resets, now)} (${until(l.resets - now)})`))));
    };
    const session = claude ? this.session() : null;
    return v_flex().id("quota-popup").size_full().p(16).gap(14).bg(t.popover).text_color(t.foreground)
      .child(h_flex().gap(8).items_center()
        .child(svg(tool.icon).size(16).flex_none())
        .child(div().flex_1().text_size(13.5).font_semibold().child(`${tool.name} plan limits`))
        .when(Boolean(at), (el) => el.child(div().text_size(11).text_color(t.dim).child(((w) => w === "now" ? "updated now" : `updated ${w} ago`)(ago(now - at))))))
      .when(!groups.length && !claude, (el) => el.child(div().text_size(12).text_color(t.dim)
        .child(`${tool.name} hasn't answered yet. It has to be installed here and signed in.`)))
      .when(!groups.length && claude, (el) => el.child(div().text_size(12).text_color(t.dim)
        .child("No current limits yet. They show once Claude Code's status line runs with claude-usage.sh (see lerdr's README).")))
      .children(groups.map((g) => v_flex().gap(12)
        .when(groups.length > 1 && Boolean(g.name), (el) => el.child(div().text_size(11).text_color(t.dim).child(g.name)))
        .children(g.limits.map(limit))))
      .when(Boolean(session), (el) => el
        .child(div().h(1).bg(t.border))
        .child(v_flex().gap(7)
          .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim).child("Last session")
            .when(Boolean(input.session_name), (el) => el.child(div().min_w(0).truncate().text_color(t.muted).child(input.session_name))))
          .children(session.map(([label, value]) => row(label, value)))));
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = look();
    // Opened as an overlay (the bar's click, or the palette's "Claude plan limits").
    if (props()?.quota || props()?.overlay) return this.popup(t);
    const space = spaces().find(s => s.active);
    const label = (name, text) => h_flex().gap(6).items_center().child(svg(icon(name)).size(13).flex_none()).child(div().max_w(260).truncate().child(text));
    return h_flex().id("strip").size_full().on_size_change((size, cx) => { this.stripW = size.width / (settings()?.zoom || 1); cx.notify(); }).px(16).gap(18).items_center().text_size(12).text_color(t.dim)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(6).items_center().children(this.quotas(t)))
      .child(div().id("palette").cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
