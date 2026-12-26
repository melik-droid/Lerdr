// Adds (add) or removes (remove) the package's keys.json bindings in the person's
// keys.json. Run by install.sh / uninstall.sh with osascript -l JavaScript.
// add: each key the person's section lacks (a whole section if they lack it), and
// one of ours from an earlier release whose command has changed; a
// key they bound to something else stays theirs, and one offered before (the
// optional last argument: the keys.json added last time) that they have since
// removed stays removed. remove: only keys still bound as
// ours, and a section left empty by that.
// Backs the file up before a change. Prints one line per section or key, or one word:
//   missing     no keys.json, or an empty one: Herdr has not written its keymap
//               yet, and a file holding only our section would replace it
//   unreadable  the file exists but can't be read as UTF-8
//   invalid     not a JSON object
//   failed      writing the file or its backup failed
// In every one-word case the file is left as it was.
ObjC.import("Foundation");
// What a key of ours did in an earlier release, and does now.
const MOVED = { "mod.open:lerdr-inbox": "lerdr-bar.inbox" };
function exists(p) { return $.NSFileManager.defaultManager.fileExistsAtPath(p); }
function read(p) {
  const s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
  return s.isNil() ? null : ObjC.unwrap(s);
}
function write(p, text) { return $(text).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null); }
function run(argv) {
  const [mode, target, source, stamp, last] = argv;
  const ours = JSON.parse(read(source));
  let before = {};
  try { if (last && exists(last)) before = JSON.parse(read(last)) || {}; } catch (e) {}
  if (!exists(target)) return "missing";
  const raw = read(target);
  if (raw === null) return "unreadable";
  if (raw.trim() === "") return "missing";
  let keys;
  try { keys = JSON.parse(raw); } catch (e) { return "invalid"; }
  if (keys === null || typeof keys !== "object" || Array.isArray(keys)) return "invalid";
  const out = [];
  let changed = false;
  for (const name of Object.keys(ours)) {
    if (mode === "add") {
      if (!(name in keys) && name in before) keys[name] = {}; // removed whole: only what is new goes in
      if (!(name in keys)) { keys[name] = ours[name]; changed = true; out.push("added " + name); continue; }
      const theirs = keys[name];
      if (theirs === null || typeof theirs !== "object" || Array.isArray(theirs)) { out.push("kept " + name); continue; }
      for (const key of Object.keys(ours[name])) {
        if (theirs[key] in MOVED && MOVED[theirs[key]] === ours[name][key]) { theirs[key] = ours[name][key]; changed = true; out.push("updated " + name + " " + key); continue; }
        if (!(key in theirs) && key in (before[name] || {})) continue;
        if (!(key in theirs)) { theirs[key] = ours[name][key]; changed = true; out.push("added " + name + " " + key); }
        else if (JSON.stringify(theirs[key]) !== JSON.stringify(ours[name][key])) out.push("kept " + name + " " + key);
      }
      if (!Object.keys(theirs).length) delete keys[name];
    } else {
      const theirs = keys[name];
      if (!(name in keys) || theirs === null || typeof theirs !== "object" || Array.isArray(theirs)) continue;
      for (const key of Object.keys(ours[name])) {
        if (!(key in theirs)) continue;
        if (JSON.stringify(theirs[key]) !== JSON.stringify(ours[name][key])) { out.push("kept " + name + " " + key); continue; }
        delete theirs[key]; changed = true; out.push("removed " + name + " " + key);
      }
      if (!Object.keys(theirs).length) { delete keys[name]; out.push("removed " + name); }
    }
  }
  if (changed) {
    if (!write(target + ".bak-" + stamp, raw)) return "failed";
    if (!write(target, JSON.stringify(keys, null, 2) + "\n")) return "failed";
  }
  return out.join("\n");
}
