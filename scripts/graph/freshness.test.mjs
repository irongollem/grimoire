import { describe, expect, it } from "vitest";
import { STALE_AFTER_FILES, countChanged, judgeFreshness } from "./freshness.mjs";

const built = { commit: "405613ff1aaaaaaa", at: "2026-11-30" };

describe("judgeFreshness", () => {
  it("says there is no graph rather than pointing an agent at one", () => {
    // Bug caught: CLAUDE.md sending every agent to a graph that does not exist on this machine.
    expect(judgeFreshness({ built: null, changedSince: null }).state).toBe("missing");
  });

  it("calls a graph stale once the code has moved past the threshold", () => {
    // Bug caught: a graph built weeks ago answering confidently about code that has since moved.
    expect(judgeFreshness({ built, changedSince: STALE_AFTER_FILES + 1 }).state).toBe("stale");
    expect(judgeFreshness({ built, changedSince: STALE_AFTER_FILES }).state).toBe("fresh");
  });

  it("calls a graph stale when its build commit is gone", () => {
    // Bug caught: a graph built on a deleted branch read as current because no diff could be taken.
    expect(judgeFreshness({ built, changedSince: null }).state).toBe("stale");
  });
});

describe("countChanged", () => {
  it("counts uncommitted and untracked files, each once", () => {
    // Bug caught: a graph built before a hundred uncommitted edits read as fresh, because only commits were counted.
    expect(countChanged("src/a.ts\nsrc/b.ts\n", "src/new.ts\n")).toBe(3);
    expect(countChanged("src/a.ts", "src/a.ts")).toBe(1);
  });

  it("counts nothing for an unchanged tree", () => {
    // Bug caught: an empty diff split into one empty line, so a clean checkout was one file changed.
    expect(countChanged("", "")).toBe(0);
  });
});
