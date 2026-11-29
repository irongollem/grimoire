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
 *   the build commit and HEAD (null: the build commit is unknown to git, e.g. built on a branch since deleted).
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
