import { describe, expect, it } from "vitest";
import { matchConditions } from "./lookupSubject";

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
