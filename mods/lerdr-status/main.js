// lerdr's bottom strip: where the space is, Claude's limits, the palette's key. It also
// keeps the closed tabs, the notes window and each Claude session's id. After Herdr's
// workspace-status (Apache-2.0).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, run, window, keys, readTextFile, appHome, checking, openOverlay, props, panes, agents, terminals, shared, setShared, nextCommand, notify, hc, exec, layoutOptions, closeOverlay } from "herdr";
import { quotaOf, ago, tabSnapshot, goneTabs, reopenArgs } from "./model.js";
import { look, icon } from "./look.js";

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
const CLOSED = "merdr.closed"; // newest first, at most 20

export default class WorkspaceStatus extends View {
  // Claude Code's plan limits, as its status line last saw them (written
  // by claude-usage.sh in this folder; see the README). Read every 30 s.
  init(_props, cx) {
    this.usage = null;
    if (checking()) return;
    const read = async (cx) => {
      const text = await readTextFile(`${appHome()}/data/merdr/claude-usage.json`).catch(() => null);
      try { this.usage = text ? JSON.parse(text) : null; } catch { this.usage = null; }
      cx.notify();
    };
    cx.spawn(read);
    cx.timer.every(30000, read);
    // the bar (not its popup) keeps the closed tabs, and cmd-shift-t
    // ("lerdr-status.reopen") brings the last one back.
    if (props()?.quota || props()?.overlay) return;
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

  quota(t) {
    const data = this.usage ? { at: this.usage.at, rate_limits: this.usage.input?.rate_limits } : null;
    const now = Date.now();
    const limits = quotaOf(data, now);
    if (!limits.length) return null;
    const tone = (pct) => pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.muted;
    return h_flex().id("claude-quota").gap(12).items_center().px(6).h(22).rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.point)).tooltip("Claude plan limits")
      .on_click(() => openOverlay({ mod: "lerdr-status", kind: "popup", at: "pointer", width: 300, height: 384, props: { quota: true } }))
      .child(svg("icons/claude.svg").size(13).flex_none())
      .children(limits.map((l) => h_flex().gap(7).items_center()
        .child(div().child(l.label === "7d" ? "Week" : l.label))
        .child(div().relative().w(METER).h(4).rounded_full().bg(t.pick)
          .child(div().id(`meter-${l.label}`).absolute().top(0).left(0).h(4).rounded_full().bg(tone(l.pct)).w(Math.max(2, METER * Math.min(l.pct, 100) / 100))
            .transition("width", { duration: 300, easing: "ease-out" })))
        .child(div().text_color(tone(l.pct)).child(`${l.pct}%`))));
  }

  // the limits in more detail, opened from the status bar: each window's
  // use against how much of it has gone by, when it starts over, and what the
  // last Claude Code session reported.
  popup(t) {
    const now = Date.now();
    const input = this.usage?.input ?? {};
    const limits = quotaOf(this.usage ? { at: this.usage.at, rate_limits: input.rate_limits } : null, now);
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
          .child(div().absolute().top(0).left(0).h(6).rounded_full().bg(tone(l.pct)).w(Math.max(6, BAR * Math.min(l.pct, 100) / 100)))
          .child(div().absolute().top(-3).left(Math.min(BAR - 2, BAR * l.elapsed)).w(2).h(12).rounded_full().bg(t.foreground).opacity(0.45)))
        .child(h_flex().justify_between().text_size(11).text_color(t.dim)
          .child(div().text_color(ahead ? t.working : t.dim).child(ahead ? `Ahead: ${gone}% of time gone` : `${gone}% of time gone`))
          .child(div().flex_none().child(`resets ${clock(l.resets, now)} (${until(l.resets - now)})`)));
    };
    const ctx = input.context_window;
    const cost = Number(input.cost?.total_cost_usd);
    const hits = Number(input.prompt_cache?.hit_ratio);
    const model = [input.model?.display_name, input.effort?.level && `${input.effort.level} effort`].filter(Boolean).join(" · ");
    return v_flex().id("quota-popup").size_full().p(16).gap(14).bg(t.popover).text_color(t.foreground)
      .child(h_flex().gap(8).items_center()
        .child(svg("icons/claude.svg").size(16))
        .child(div().flex_1().text_size(13.5).font_semibold().child("Claude plan limits"))
        .when(Boolean(this.usage?.at), (el) => el.child(div().text_size(11).text_color(t.dim).child(((w) => w === "now" ? "updated now" : `updated ${w} ago`)(ago(now - this.usage.at))))))
      .when(!limits.length, (el) => el.child(div().text_size(12).text_color(t.dim)
        .child("No current limits yet. They show once Claude Code's status line runs with claude-usage.sh (see lerdr's README).")))
      .children(limits.map(limit))
      .when(Boolean(input.session_id), (el) => el
        .child(div().h(1).bg(t.border))
        .child(v_flex().gap(7)
          .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim).child("Last session")
            .when(Boolean(input.session_name), (el) => el.child(div().min_w(0).truncate().text_color(t.muted).child(input.session_name))))
          .when(Boolean(model), (el) => el.child(row("Model", model)))
          .when(Number.isFinite(Number(ctx?.used_percentage)), (el) => el.child(row("Context",
            `${ctx.used_percentage}% of ${ctx.context_window_size >= 1e6 ? `${ctx.context_window_size / 1e6}M` : `${Math.round(ctx.context_window_size / 1000)}k`}`)))
          .when(Number.isFinite(cost), (el) => el.child(row("Session cost", `$${cost.toFixed(2)}`)))
          .when(Number.isFinite(hits), (el) => el.child(row("Cache hits", `${Math.round(hits * 100)}%`)))));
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
    const quota = layoutOptions().claude_limits === false ? null : this.quota(t);
    const label = (name, text) => h_flex().gap(6).items_center().child(svg(icon(name)).size(13).flex_none()).child(div().max_w(260).truncate().child(text));
    return h_flex().size_full().px(16).gap(18).items_center().text_size(12).text_color(t.dim)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(div().flex_1())
      .when(Boolean(quota), (el) => el.child(quota))
      .child(div().id("palette").cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
