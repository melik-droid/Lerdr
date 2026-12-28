// Lerdr: this space's past Claude Code conversations (cmd-shift-h, or "Claude
// sessions" in the command palette), newest first, by the title Claude Code
// gave them. Enter or a click resumes one in a new tab in its folder
// (`claude --resume <id>`); one still running is shown, not started twice.
// Up and Down pick, Esc closes. Read from Claude Code's own files under
// ~/.claude/projects: only each one's title and when it last changed.

import { View, image } from "gpui-kit";
import { InputState, ScrollHandle } from "gpui-base";
import { menuClosed } from "./menus.js";
import { dim, undim } from "./dim.js";
import { sheet, framed, searchLine, chip, tag, row, note, empty, keysLine, list as list_, ROW, ROW2 } from "./sheet.js";
import { exec, focused, spaces, panes, home, props, closeOverlay, theme, checking, nextCommand, run, shared } from "herdr";
import { shortFolder, claudeProject, sessionRows, ago } from "./model.js";

// For each "<folder>\t<project dir>" pair: its 60 newest conversations, with a
// title from near the end of the file (a /rename wins over Claude Code's own),
// else from the start. Prints "<folder>\t<id>\t<modified s>\t<title>".
const LIST = `for pair in "$@"; do
  folder=\${pair%%	*}; dir="$HOME/.claude/projects/\${pair#*	}"
  [ -d "$dir" ] || continue
  ls -t "$dir" 2>/dev/null | grep '\\.jsonl$' | head -60 | while IFS= read -r f; do
    p="$dir/$f"
    end=$(tail -c 400000 "$p" 2>/dev/null)
    t=$(printf '%s' "$end" | grep -o '"customTitle":"[^"]*"' | tail -1)
    [ -n "$t" ] || t=$(printf '%s' "$end" | grep -o '"aiTitle":"[^"]*"' | tail -1)
    [ -n "$t" ] || t=$(grep -m1 -o '"aiTitle":"[^"]*"' "$p" 2>/dev/null)
    t=\${t#*\\":\\"}; t=\${t%\\"}
    printf '%s\\t%s\\t%s\\t%s\\n' "$folder" "\${f%.jsonl}" "$(stat -f %m "$p" 2>/dev/null || stat -c %Y "$p")" "$t"
  done
done
exit 0`;

export default class LerdrSessions extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.risen = false;
    cx.timer.after(16, (cx) => { this.risen = true; cx.notify(); });
    if (!checking()) dim(props()?.overlay);
    this.rows = null; // null while reading
    this.at = 0;
    this.filter = InputState.new({ placeholder: "Search Claude sessions…" });
    this.filter.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.filter.on("submit", () => this.open(this.shown()[this.at]));
    this.filter.focus();
    // The space on screen, and its focused pane if the keyboard is there.
    const space = spaces().find((s) => s.active);
    const f = focused()?.space === space?.id ? focused() : null;
    this.space = space ?? null;
    // Every folder the space's panes work in: Claude Code files a conversation
    // under the folder it started in. The space's own folder only when no pane
    // says (it is where the space was made, and can be another project by now).
    const mine = panes().filter((p) => space?.tabs?.some((tab) => tab.id === p.tab)).map((p) => p.cwd);
    this.folders = [...new Set([f?.cwd, ...mine].filter(Boolean))];
    if (!this.folders.length && space?.folder) this.folders = [space.folder];
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") this.filter.focus();
      }
    });
    if (checking() || space?.machine) { this.rows = []; return; }
    cx.spawn(async (cx) => {
      const pairs = this.folders.map((d) => `${d}\t${claudeProject(d)}`);
      const r = await exec("sh", ["-c", LIST, "sh", ...pairs], { timeout: 20000 }).catch(() => null);
      this.rows = sessionRows(r?.stdout ?? "");
      cx.notify();
    });
  }

  // Herdr calls it too, when a press beside it closes it.
  close() {
    menuClosed("lerdr-sessions");
    undim(props()?.overlay);
    closeOverlay(props()?.overlay);
  }

  shown() {
    const q = this.filter.value().trim().toLowerCase();
    return (this.rows ?? []).filter((r) => !q || r.title.toLowerCase().includes(q) || r.id.startsWith(q));
  }

  // Running somewhere: go there. Else a new tab in its folder, in this space.
  open(r) {
    if (!r) return;
    this.close();
    const live = Object.entries(shared("merdr.claude.sessions") ?? {}).find(([, sid]) => sid === r.id)?.[0];
    if (live) return run("agent.focus", { terminal: live });
    run("tab.new", { space: this.space?.id, folder: r.folder, argv: ["claude", "--resume", r.id], focus: true });
  }

  render() {
    const t = theme();
    const rows = this.shown();
    const n = rows.length;
    const now = Date.now();
    const running = new Set(Object.values(shared("merdr.claude.sessions") ?? {}));
    const many = this.folders.length > 1;
    const shownRows = rows.slice(0, 80);
    const item = (r, i) => row(t, {
      id: `ses-${r.id}`, on: i === this.at, icon: image("icons/claude.svg").w(15).h(15),
      title: r.title || "Untitled conversation", muted: false,
      sub: many ? shortFolder(r.folder, home()) : null,
      onClick: () => this.open(r), onPoint: (cx) => { if (this.at !== i) { this.at = i; cx.notify(); } },
      meta: [running.has(r.id) ? tag(t, "Running", t.working) : null, note(t, ago(now - r.at))],
    });
    const quiet = this.space?.machine
      ? empty(t, `This space is on ${this.space.machine}.`, "Its Claude Code sessions live there.")
      : this.rows === null ? empty(t, "Reading sessions…")
        : !n ? (this.filter.value().trim() ? empty(t, "No session matches.") : empty(t, "No Claude Code sessions here yet.", "They show up once Claude Code runs in this space's folders."))
          : null;
    return framed(t, sheet(t, "lerdr-sessions"), this.risen).relative().track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down" && n) this.at = (this.at + 1) % n;
        else if (e.key === "up" && n) this.at = (this.at - 1 + n) % n;
        else if (e.key === "enter") return this.open(rows[this.at]);
        else return;
        this.scroll.scroll_to_item(this.at);
        cx.notify();
      })
      .child(searchLine(t, this.filter, chip(t, shortFolder(this.folders[0] ?? "", home()))))
      .when(Boolean(quiet), (el) => el.child(quiet))
      .when(!quiet, (el) => el.child(list_("ses-list", shownRows.length * (many ? ROW2 : ROW), many ? 9 * ROW2 : 11 * ROW, this.scroll).children(shownRows.map(item))))
      .child(keysLine(t, [["↑ ↓", "Move"], ["↵", "Resume"]], n ? `${n} session${n === 1 ? "" : "s"}` : "Claude sessions"));
  }
}
