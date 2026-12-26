// How many lines a folder's repo has changed since its last commit. New text
// files count as added lines. Reads only: --no-optional-locks keeps git from
// rewriting its index, which would wake everything that watches the repo.
// dev/sync.sh copies this file into the mods that import "./git.js".

import { exec } from "herdr";
import { diffStat } from "./model.js";

const DIFF = `git() { command git --no-optional-locks "$@"; }
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$top" || exit 0
if git rev-parse -q --verify HEAD >/dev/null; then git diff --shortstat HEAD; else git diff --shortstat --cached; fi
git ls-files -oz --exclude-standard | head -c 60000 | xargs -0 grep -Ihc '' 2>/dev/null | awk '{n+=$1} END {print "untracked " n+0}'`;

// { add, del }, or null: no repo, no change, or it couldn't be read.
export async function readDiff(cwd, on) {
  if (!cwd) return null;
  const r = await exec("sh", ["-c", DIFF], { cwd, on: on ?? undefined, timeout: 8000 }).catch(() => null);
  return r?.code === 0 ? diffStat(r.stdout) : null;
}
