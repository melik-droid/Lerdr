// Lerdr: open the focused pane's folder in an editor (cmd-shift-o, or "Open
// folder in…" in the command palette). It finds the editors installed on this
// computer by itself, with their own icons, and puts the one used last first.
// Up and Down pick, Enter or 1 to 9 open, Esc closes. The way to find editors
// and their icons follows Kanso's Open with (jlopezlira/herdr-kanso, Apache-2.0).

import { View, div, image, svg } from "gpui-kit";
import { ScrollHandle } from "gpui-base";
import { menuClosed } from "./menus.js";
import { dim, undim } from "./dim.js";
import { sheet, framed, titleLine, row, key, note, empty, keysLine, list as list_, ROW } from "./sheet.js";
import { exec, focused, spaces, panes, home, appHome, props, closeOverlay, theme, checking, nextCommand, setShared } from "herdr";
import { shortFolder, editorOrder } from "./model.js";

// Editors by their macOS app name, or their command where there is no app.
const EDITORS = [
  { id: "cursor", name: "Cursor", mac: ["Cursor.app"], cli: ["cursor"] },
  { id: "vscode", name: "VS Code", mac: ["Visual Studio Code.app"], cli: ["code"] },
  { id: "zed", name: "Zed", mac: ["Zed.app"], cli: ["zed"] },
  { id: "windsurf", name: "Windsurf", mac: ["Windsurf.app"], cli: ["windsurf"] },
  { id: "antigravity", name: "Antigravity", mac: ["Antigravity.app"], cli: ["antigravity"] },
  { id: "kiro", name: "Kiro", mac: ["Kiro.app"], cli: ["kiro"] },
  { id: "sublime", name: "Sublime Text", mac: ["Sublime Text.app"], cli: ["subl"] },
  { id: "nova", name: "Nova", mac: ["Nova.app"] },
  { id: "webstorm", name: "WebStorm", mac: ["WebStorm.app"] },
  { id: "pycharm", name: "PyCharm", mac: ["PyCharm.app", "PyCharm CE.app", "PyCharm Professional Edition.app"] },
  { id: "idea", name: "IntelliJ IDEA", mac: ["IntelliJ IDEA.app", "IntelliJ IDEA CE.app", "IntelliJ IDEA Ultimate.app"] },
  { id: "xcode", name: "Xcode", mac: ["Xcode.app"] },
  { id: "finder", name: "Finder", always: true },
];

// One line per editor found: "app <name> <path>" or "cli <name> <path>".
const DETECT = `for a in "$@"; do
  case "$a" in
    app:*) n=\${a#app:}
      for d in /Applications "$HOME/Applications" /Applications/Setapp "$HOME/Applications/JetBrains Toolbox"; do
        if [ -d "$d/$n" ]; then printf 'app\\t%s\\t%s\\n' "$n" "$d/$n"; break; fi
      done;;
    cli:*) n=\${a#cli:}
      p=$(command -v "$n" 2>/dev/null) && case "$p" in /*) printf 'cli\\t%s\\t%s\\n' "$n" "$p";; esac;;
  esac
done`;

// Each app's own icon as a 64 px PNG, made once from its .icns.
const ICONS = `out=$1; shift; mkdir -p "$out"
while [ $# -gt 1 ]; do
  id=$1; app=$2; shift 2
  [ -f "$out/$id.png" ] && continue
  f=$(plutil -extract CFBundleIconFile raw "$app/Contents/Info.plist" 2>/dev/null) || continue
  case "$f" in *.icns) ;; *) f="$f.icns";; esac
  [ -f "$app/Contents/Resources/$f" ] && sips -s format png -Z 64 "$app/Contents/Resources/$f" --out "$out/$id.png" >/dev/null 2>&1
done
exit 0`;

const ICON_DIR = "data/merdr/editor-icons"; // under the app home, where image() looks
const RECENT = "merdr-open.recent";

export default class LerdrOpen extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    this.risen = false;
    cx.timer.after(16, (cx) => { this.risen = true; cx.notify(); });
    if (!checking()) dim(props()?.overlay);
    this.found = null; // null while looking
    this.error = null;
    this.at = 0;
    // The space on screen, and its focused pane if the keyboard is there.
    const space = spaces().find((s) => s.active);
    const f = focused()?.space === space?.id ? focused() : null;
    const pane = panes().find((p) => p.cwd && space?.tabs?.some((tab) => tab.id === p.tab && tab.active));
    // Go to's "Open in editor" says which folder.
    const asked = props()?.folder ? props() : null;
    this.folder = asked?.folder || f?.cwd || pane?.cwd || space?.folder || home();
    this.machine = asked ? asked.machine ?? null : space?.machine ?? null;
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") this.handle.focus();
      }
    });
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const args = EDITORS.flatMap((e) => [...(e.mac ?? []).map((m) => `app:${m}`), ...(e.cli ?? []).map((c) => `cli:${c}`)]);
        const r = await exec("sh", ["-c", DETECT, "sh", ...args]);
        const hits = r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t"));
        const found = EDITORS.flatMap((e) => {
          if (e.always) return [{ ...e }];
          const app = hits.find(([k, n]) => k === "app" && e.mac?.includes(n));
          const cli = hits.find(([k, n]) => k === "cli" && e.cli?.includes(n));
          return app || cli ? [{ ...e, app: app?.[2], cliPath: cli?.[2] }] : [];
        });
        this.found = editorOrder(found, this.recent());
        cx.notify();
        const pairs = this.found.flatMap((e) => (e.app ? [e.id, e.app] : []));
        if (pairs.length) {
          await exec("sh", ["-c", ICONS, "sh", `${appHome()}/${ICON_DIR}`, ...pairs]);
          const have = await exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls', "sh", `${appHome()}/${ICON_DIR}`]);
          const ids = new Set(have.stdout.split("\n").map((n) => n.replace(/\.png$/, "")));
          for (const e of this.found) e.icon = ids.has(e.id) ? `${ICON_DIR}/${e.id}.png` : null;
          cx.notify();
        }
      } catch (err) {
        this.error = String(err?.message ?? err);
        this.found = [];
        cx.notify();
      }
    });
  }

  recent() {
    try { return JSON.parse(localStorage.getItem(RECENT) ?? "[]"); } catch { return []; }
  }

  // Herdr calls it too, when a press beside it closes it.
  close() {
    menuClosed("lerdr-open");
    undim(props()?.overlay);
    closeOverlay(props()?.overlay);
  }

  async open(e) {
    if (!e) return;
    this.close();
    localStorage.setItem(RECENT, JSON.stringify([e.id, ...this.recent().filter((x) => x !== e.id)].slice(0, 12)));
    // The toolbar's editor button shows the one used last.
    setShared("merdr.editor.last", { id: e.id, name: e.name, icon: e.icon ?? null });
    if (e.id === "finder") return exec("open", [this.folder]);
    if (e.app) return exec("open", ["-a", e.app, this.folder]);
    if (e.cliPath) return exec("sh", ["-c", 'nohup "$@" >/dev/null 2>&1 &', "sh", e.cliPath, this.folder]);
  }

  render() {
    const t = theme();
    const list = this.found ?? [];
    const remote = Boolean(this.machine);
    const n = list.length;
    const last = this.recent()[0];
    const icon = (e) => e.icon ? image(e.icon).w(20).h(20)
      : e.id === "finder" ? svg("mods/lerdr-open/folder.svg").size(17).text_color(t.muted)
        : div().size(20).rounded(5).bg(t.accent).flex().items_center().justify_center()
          .text_size(11).font_bold().text_color("#ffffff").child(e.name[0]);
    const item = (e, i) => row(t, {
      id: `open-${e.id}`, on: i === this.at, icon: icon(e), title: e.name,
      onClick: () => this.open(e), onPoint: (cx) => { if (this.at !== i) { this.at = i; cx.notify(); } },
      meta: [e.id === last ? note(t, "last used") : null, i < 9 ? key(t, String(i + 1)) : null],
    });
    return framed(t, sheet(t, "lerdr-open"), this.risen).relative().track_focus(this.handle)
      .on_key_down((ev, cx) => {
        const k = ev.key;
        if (ev.modifiers?.control || ev.modifiers?.platform || ev.modifiers?.alt) return;
        if (k === "escape") return this.close();
        if (k === "down" && n) this.at = (this.at + 1) % n;
        else if (k === "up" && n) this.at = (this.at - 1 + n) % n;
        else if (k === "enter") return this.open(list[this.at]);
        else if (/^[1-9]$/.test(k)) return this.open(list[Number(k) - 1]);
        else return;
        this.scroll.scroll_to_item(this.at);
        cx.notify();
      })
      .child(titleLine(t, { icon: svg("mods/lerdr-open/code.svg").size(16).text_color(t.muted), title: "Open in", where: shortFolder(this.folder, home()) }))
      .when(remote, (el) => el.child(empty(t, `This folder is on ${this.machine}.`, "Editors here open folders on this computer.")))
      .when(!remote && this.found === null, (el) => el.child(empty(t, "Looking for editors…")))
      .when(!remote && Boolean(this.error), (el) => el.child(empty(t, "Could not look for editors.", this.error)))
      .when(!remote && n > 0, (el) => el.child(list_("open-list", n * ROW, 9 * ROW, this.scroll).children(list.map(item))))
      .child(keysLine(t, [["↑ ↓", "Move"], ["↵", "Open"], ["1–9", "Pick"]]));
  }
}
