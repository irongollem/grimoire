/**
 * Whether the local graphify graph can be trusted for a structure question (#1330).
 *
 * The graph is per machine and gitignored, so nothing keeps it current: it describes the commit it was built at.
 * An agent told to query it first needs to know, cheaply, whether it exists and how far the code has moved since.
 * A stale graph is worse than none, because it answers confidently about code that has moved.
 */

/** Files changed since the build before the graph is called stale. A day of ordinary work in this repo stays under it. */
export const STALE_AFTER_FILES = 40;

/**
 * @param {{ built: { commit: string, at: string } | null, changedSince: number | null }} input
 *   `built` is the stamp the last build wrote (null: no graph). `changedSince` is how many tracked files differ between
 *   the build commit and the working tree, uncommitted and untracked files included (null: the build commit is unknown
 *   to git, e.g. built on a branch since deleted).
 * @returns {{ state: "missing" | "fresh" | "stale", reason: string }}
 */
export function judgeFreshness({ built, changedSince }) {
  if (built === null) {
    return { state: "missing", reason: "No graph on this machine: run `npm run graph`, or use ripgrep." };
  }
  if (changedSince === null) {
    return { state: "stale", reason: `Built at ${built.commit.slice(0, 9)}, which this checkout no longer has: rebuild.` };
  }
  if (changedSince > STALE_AFTER_FILES) {
    return {
      state: "stale",
      reason: `Built at ${built.commit.slice(0, 9)} (${built.at}); ${changedSince} files changed since: rebuild, or use ripgrep.`,
    };
  }
  return { state: "fresh", reason: `Built at ${built.commit.slice(0, 9)} (${built.at}); ${changedSince} files changed since.` };
}

/**
 * How many files differ from the build: the tracked files `git diff --name-only <commit>` lists (committed and
 * uncommitted edits alike) plus the untracked ones `git ls-files --others --exclude-standard` lists, each counted once.
 * Mid-task most edits are not committed yet, and a graph that ignored them would read as fresh while it is not.
 * @param {string} trackedOut @param {string} untrackedOut
 */
export function countChanged(trackedOut, untrackedOut) {
  const lines = (out) => out.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  return new Set([...lines(trackedOut), ...lines(untrackedOut)]).size;
}
