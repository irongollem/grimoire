import { describe, expect, it } from "vitest";
import {
  landmarkPinFor,
  MADE_PLACE_TYPES,
  parentFor,
  placesToMake,
  rollPlaceName,
  type MadePlace,
} from "@/mapwright/lib/place/madePlace";
import type { Point } from "@/mapwright/public/types";

const made = (id: string, kind: "house" | "landmark"): MadePlace => ({
  id,
  name: id,
  location_type: "building",
  era_start: null,
  parent_id: "town",
  target: { kind, id: `t-${id}`, landmark: kind === "house" ? null : "temple", name: null, at: [3, 4], rings: [] },
});

const square = (x: number): Point[] => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]];
const drawn = (x: number) => ({ id: `d${x}`, name: "Docks", ring: square(x) });

describe("landmarkPinFor", () => {
  it("pins a landmark in its own kind at the tapped spot, and never a house", () => {
    expect(landmarkPinFor(made("fane", "landmark"), "pin")).toEqual({ id: "pin", kind: "temple", x: 3, y: 4, locationId: "fane" });
    // Bug: a house pin in the recipe, which the generator clears ground for.
    expect(landmarkPinFor(made("house", "house"), "pin")).toBeNull();
  });
});

describe("placesToMake", () => {
  it("makes every house, and only the landmarks the recipe still pins", () => {
    const places = [made("house", "house"), made("kept", "landmark"), made("gone", "landmark")];
    const pins = [{ id: "p", kind: "temple", x: 0, y: 0, locationId: "kept" }];
    expect(placesToMake(places, pins).map((p) => p.id)).toEqual(["house", "kept"]);
  });
});

describe("parentFor", () => {
  const at: Point = [5, 5];

  it("takes the district place pinned in the drawn ring around the spot", () => {
    expect(parentFor(at, "town", [drawn(0)], [{ id: "docks", at: [1, 1] }, { id: "far", at: [25, 5] }])).toBe("docks");
  });

  it.each([
    ["the spot is outside the ring", [drawn(20)], [{ id: "docks", at: [25, 5] as Point }]],
    ["no district place is pinned in it", [drawn(0)], []],
    ["two are pinned in it", [drawn(0)], [{ id: "a", at: [1, 1] as Point }, { id: "b", at: [2, 2] as Point }]],
    ["two rings around the spot name different places", [drawn(0), drawn(4)], [{ id: "a", at: [1, 1] as Point }, { id: "b", at: [12, 5] as Point }]],
  ])("takes the settlement when %s", (_why, districts, children) => {
    expect(parentFor(at, "town", districts, children)).toBe("town");
  });
});

describe("rollPlaceName", () => {
  it.each(MADE_PLACE_TYPES)("gives a %s the same name for a seed, and hundreds across seeds", (type) => {
    const names = Array.from({ length: 3000 }, (_, seed) => rollPlaceName(type, seed));
    expect(rollPlaceName(type, 7)).toBe(names[7]);
    expect(new Set(names).size).toBeGreaterThan(250);
    expect(names.filter((name) => /undefined|[{}]/.test(name))).toEqual([]);
  });
});
