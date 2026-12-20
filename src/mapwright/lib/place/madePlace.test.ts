import { describe, expect, it } from "vitest";
import {
  madePin,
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
  target: {
    kind,
    id: `t-${id}`,
    landmark: kind === "house" ? null : "temple",
    name: null,
    at: [3, 4],
    rings: [],
    ...(kind === "house" ? { house: { id: "tapped", kind: "house" as const, x: 3, y: 4 } } : { angle: 1.2 }),
  },
});

const square = (x: number): Point[] => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]];
const drawn = (x: number) => ({ id: `d${x}`, name: "Docks", ring: square(x) });

describe("madePin", () => {
  it.each([
    ["a landmark in its own kind, facing as it did (bug: the pinned temple turned round)", "landmark", { kind: "temple", angle: 1.2 }],
    ["a house with what the tap answered (bug: a place with nothing holding its house)", "house", { kind: "house" }],
  ] as const)("pins %s", (_what, kind, expected) => {
    expect(madePin(made("fane", kind), "pin")).toEqual({ id: "pin", x: 3, y: 4, locationId: "fane", ...expected });
  });
});

describe("madePin for a cut", () => {
  it("pins where the square was cut, holding only the place (bug: a cut writes no pin, or pins a landmark there)", () => {
    const cut: MadePlace = { ...made("yard", "house"), target: { kind: "cut", id: "cut", landmark: null, name: null, at: [3, 4], rings: [] }, cut: { squares: 24, mapId: "m", rooms: [] } };
    expect(madePin(cut, "pin")).toStrictEqual({ id: "pin", kind: "cut", x: 3, y: 4, locationId: "yard" });
  });
});

describe("placesToMake", () => {
  it("makes only the places the recipe still pins (bug: a place taken off still created)", () => {
    const places = [made("house", "house"), made("kept", "landmark"), made("gone", "landmark")];
    const pins = ["house", "kept"].map((locationId) => ({ id: locationId, kind: "temple", x: 0, y: 0, locationId }));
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
