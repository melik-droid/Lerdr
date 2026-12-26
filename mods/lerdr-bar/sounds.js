// The sound when an agent finishes or needs you: lerdr's own, or Herdr's.
// Herdr plays what `sounds` in settings.json names, for every layout, so picking
// one writes it there. A sound the person put there themselves is never touched.

export const WOOD = { done: "mods/lerdr-bar/wood-done.mp3", blocked: "mods/lerdr-bar/wood-blocked.mp3" };

// settings.json's text with the picked sound ("wood" or "herdr"); null when it
// already says so, or can't be read.
export function withSound(text, choice) {
  let all;
  try { all = JSON.parse(text?.trim() ? text : "{}"); } catch { return null; }
  const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  if (!object(all) || (all.sounds !== undefined && !object(all.sounds))) return null;
  const sounds = { ...all.sounds };
  let changed = false;
  for (const [name, file] of Object.entries(WOOD)) {
    if (choice === "wood" && !sounds[name]) { sounds[name] = file; changed = true; }
    if (choice === "herdr" && sounds[name] === file) { delete sounds[name]; changed = true; }
  }
  return changed ? `${JSON.stringify({ ...all, sounds }, null, 2)}\n` : null;
}
