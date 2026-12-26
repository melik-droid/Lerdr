// Takes lerdr's alert sounds out of the person's settings.json. Run by
// uninstall.sh with osascript -l JavaScript: the files they name go with the mods.
// Prints "removed", or nothing when there was nothing of ours or it can't be read.
ObjC.import("Foundation");
function write(p, text) { return $(text).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null); }
function run([target, stamp]) {
  const s = $.NSString.stringWithContentsOfFileEncodingError(target, $.NSUTF8StringEncoding, null);
  if (s.isNil()) return "";
  const raw = ObjC.unwrap(s);
  let all;
  try { all = JSON.parse(raw); } catch (e) { return ""; }
  const sounds = all && all.sounds;
  if (!sounds || typeof sounds !== "object") return "";
  const ours = ["done", "blocked"].filter((name) => /^mods\/lerdr-bar\//.test(sounds[name]));
  if (!ours.length) return "";
  for (const name of ours) delete sounds[name];
  if (!write(target + ".bak-" + stamp, raw)) return "";
  return write(target, JSON.stringify(all, null, 2) + "\n") ? "removed" : "";
}
