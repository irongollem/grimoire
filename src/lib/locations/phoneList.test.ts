import { describe, expect, it } from "vitest";
import { buildAtlasIndex } from "./tree";
import { cutRows, levelRows, levelTrail, openingLevel, parentLevel } from "./phoneList";
import type { LocationSummary } from "@/types/location.types";

const place = (id: string, parent_id: string | null = null) =>
  ({ id, name: id, parent_id, location_type: "town", sort_order: null }) as unknown as LocationSummary;

// caldmark > march > redbrook > (oldtown, mill); caldmark > coast
const index = buildAtlasIndex([
  place("caldmark"), place("march", "caldmark"), place("coast", "caldmark"),
  place("redbrook", "march"), place("oldtown", "redbrook"), place("mill", "redbrook"),
]);

describe("openingLevel", () => {
  // Bug: opening on the parent of a place that has its own places inside, hiding what the DM is standing in.
  it("opens on the place itself when it has places inside", () => {
    expect(openingLevel(index, "redbrook")).toBe("redbrook");
  });
  // Bug: a leaf opening on an empty level of its own.
  it("opens on the level a leaf stands in", () => {
    expect(openingLevel(index, "mill")).toBe("redbrook");
  });
  // Bug: a top-level leaf, or no place, finding a parent that does not exist.
  it("opens on the top level for a root leaf, an unknown place and no place", () => {
    expect(openingLevel(buildAtlasIndex([place("solo")]), "solo")).toBeNull();
    expect(openingLevel(index, "gone")).toBeNull();
    expect(openingLevel(index, null)).toBeNull();
  });
});

describe("parentLevel", () => {
  it("goes up one place, and to the top from a root or from a parent the list cannot see", () => {
    expect(parentLevel(index, "redbrook")).toBe("march");
    expect(parentLevel(index, "caldmark")).toBeNull();
    // Bug: a parent outside the list (shared or scoped away) leaving the DM on a level that cannot be left.
    expect(parentLevel(buildAtlasIndex([place("orphan", "elsewhere")]), "orphan")).toBeNull();
  });
});

describe("levelRows", () => {
  it("lists the places in a level with whether each has places inside, and the top level for null", () => {
    expect(levelRows(index, "march").map((r) => [r.loc.id, r.hasChildren, r.descendantCount])).toEqual([["redbrook", true, 2]]);
    expect(levelRows(index, null).map((r) => r.loc.id)).toEqual(["caldmark"]);
    expect(levelRows(index, "mill")).toEqual([]);
  });
});

describe("cutRows", () => {
  // Bugs: an off-by-one at the cut (eight shown + "1 more"), and a negative "more" under the limit.
  it("shows eight and counts the rest, with nothing more at or under eight", () => {
    const ten = Array.from({ length: 10 }, (_, i) => i);
    expect(cutRows(ten)).toEqual({ shown: ten.slice(0, 8), more: 2 });
    expect(cutRows(ten.slice(0, 8))).toEqual({ shown: ten.slice(0, 8), more: 0 });
    expect(cutRows([])).toEqual({ shown: [], more: 0 });
  });
});

describe("levelTrail", () => {
  it("is the chain from the top to the level, empty at the top", () => {
    expect(levelTrail(index, "redbrook").map((l) => l.id)).toEqual(["caldmark", "march", "redbrook"]);
    expect(levelTrail(index, null)).toEqual([]);
  });
});
