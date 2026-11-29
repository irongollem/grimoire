import { describe, expect, it } from "vitest";
import { STALE_AFTER_FILES, judgeFreshness } from "./freshness.mjs";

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
