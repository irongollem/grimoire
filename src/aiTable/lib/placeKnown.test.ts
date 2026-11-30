import { describe, expect, it } from "vitest";
import { placeSummaryFor } from "./placeKnown";

const place = (id: string, player_summary: string | null = "A sealed workshop, dark for twelve years.") => ({ id, player_summary });

describe("placeSummaryFor", () => {
  // Bug caught: the DM's row read straight onto the page, describing a place the projection never returned for the character.
  it("says nothing of a place the projection did not return", () => {
    expect(placeSummaryFor([place("other")], "workshop")).toBeNull();
    expect(placeSummaryFor([], "workshop")).toBeNull();
    expect(placeSummaryFor(undefined, "workshop")).toBeNull();
  });

  // Bug caught: a place the server returned was dropped by a second client-side audience test.
  it("gives the player summary of a place the projection returned", () => {
    expect(placeSummaryFor([place("other"), place("workshop")], "workshop")).toBe("A sealed workshop, dark for twelve years.");
  });

  it("says nothing when the party is nowhere", () => {
    expect(placeSummaryFor([place("workshop")], null)).toBeNull();
  });

  // Bug caught: an empty paragraph under the place's name for a place with no summary written.
  it("says nothing for a blank summary", () => {
    expect(placeSummaryFor([place("workshop", "   ")], "workshop")).toBeNull();
    expect(placeSummaryFor([place("workshop", null)], "workshop")).toBeNull();
  });
});
