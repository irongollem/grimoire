import { describe, expect, it } from "vitest";
import { upgradeLegacyAiLevel } from "./legacyAiLevel";

describe("upgradeLegacyAiLevel", () => {
  // Bugs (#1449): an old backup restored with its choice dropped, a declined one turned on, or the column that is
  // gone riding into the insert.
  it.each([
    [true, { ai_level: "everything" }],
    [false, { ai_level: "search", ai_level_reask: true }],
    [null, { ai_level: null }],
  ])("reads an old file's ai_enabled %s", (ai_enabled, expected) => {
    expect(upgradeLegacyAiLevel({ name: "Old", ai_enabled })).toEqual({ name: "Old", ...expected });
  });

  it("leaves a current file's choice alone", () => {
    expect(upgradeLegacyAiLevel({ ai_level: "none", ai_level_reask: false })).toEqual({ ai_level: "none", ai_level_reask: false });
  });
});
