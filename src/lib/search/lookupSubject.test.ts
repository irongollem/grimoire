import { describe, expect, it } from "vitest";
import { LOOKUP_KIND_LABELS, LOOKUP_READER_KINDS, matchConditions } from "./lookupSubject";

describe("matchConditions", () => {
  // Bug: an empty box matches every condition, filling the results before anything is typed.
  it("names none for an empty or blank term", () => {
    expect(matchConditions("", "2014")).toEqual([]);
    expect(matchConditions("  ", "2014")).toEqual([]);
  });

  // Bug: list order kept, so "in" offers Blinded above Incapacitated and Invisible.
  it("puts the conditions that start with the term first", () => {
    const names = matchConditions("IN", "2024").map((s) => (s.kind === "condition" ? s.name : ""));
    expect(names.slice(0, 2)).toEqual(["Incapacitated", "Invisible"]);
    expect(names).toContain("Blinded");
  });
});

describe("roll tables", () => {
  // Bug: a roll table read as a plain search line (no roll) or under the wrong name.
  it("are read in place and named", () => {
    expect(LOOKUP_READER_KINDS).toContain("roll_table");
    expect(LOOKUP_KIND_LABELS.roll_table).toBe("Roll table");
  });
});
