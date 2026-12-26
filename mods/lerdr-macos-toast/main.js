// The corner note as the package draws it (toast.js,
// which also keeps the inbox), and while Herdr is not the app in
// front, the same note in macOS Notification Center too. The layout names this
// mod as its "toast".
//
// First choice is Herdr Notify (extras/macos-notify/notifier in the repo, built into
// ~/Applications): it shows Herdr's name and icon, and a click runs the note's
// action in Herdr (an agent: agent.focus) and brings Herdr forward. Without it,
// osascript posts the note under Script Editor's name. Herdr plays its own alert
// sound, so the macOS note stays silent.

import { props, exec, checking, home, window } from "herdr";
import Toast from "./toast.js";

// Title and body go in as arguments, so quotes or backslashes in them are just text.
const SCRIPT = [
  "on run argv",
  "display notification (item 2 of argv) with title (item 1 of argv) subtitle (item 3 of argv)",
  "end run",
];

async function post({ title, body, subtitle, action }) {
  const notifier = `${home()}/Applications/Herdr Notify.app/Contents/MacOS/herdr-notify`;
  const args = ["--title", title, "--body", body, "--subtitle", subtitle];
  if (action?.name) args.push("--action", JSON.stringify({ name: action.name, args: action.args ?? {} }));
  try {
    const r = await exec(notifier, args, { timeout: 15000 });
    if (r.code === 0) return;
  } catch {
    // Not built yet, or it could not start: fall back below.
  }
  await exec("osascript", [...SCRIPT.flatMap((line) => ["-e", line]), title, body, subtitle], { timeout: 10000 });
}

export default class LerdrMacosToast extends Toast {
  init(initProps, cx) {
    super.init(initProps, cx);
    // Looking at Herdr, the corner note is enough.
    const p = props() ?? {};
    // Its own window (see toast.js) is the same note again.
    if (checking() || window()?.active || p.slot !== undefined) return;
    const note = {
      title: p.title || "Herdr",
      body: p.body ?? "",
      subtitle: p.level === "error" ? "Error" : "",
      action: p.action,
    };
    cx.spawn(() => post(note));
  }
}
