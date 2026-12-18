/*
 * The shape of a house pin (#1456, "Make this a place"). Bug: a hand-edited or imported recipe with a half-written
 * house reached the generator, which stood a building with no corners, or one as wide as the sheet.
 */
import { describe, expect, it } from "vitest";
import { MAX_HOUSE_PARTS, MAX_HOUSE_RING, MAX_HOUSE_SPAN } from "@/mapwright/public/houseShape";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const square = (x: number, y: number, size = 6) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
const house = () => ({
  parts: [{ ring: square(0, 0), ridge: [[0, 3], [6, 3]], role: "house" }],
  lot: { ring: square(-2, -2, 12), frontage: [[-2, 10], [10, 10]] },
  use: "house",
  zone: "core",
  shade: 0.4,
});
const pin = (over: object = {}, id = "h") => ({ id, kind: "house", x: 3, y: 3, locationId: "loc", house: house(), ...over });
const pins = (...list: object[]) =>
  parsePlaceRecipe({ maker: "town", town: { seed: 1, pins: list } })!.town.pins;

describe("a house pin", () => {
  it("is kept whole with its house", () => {
    expect(pins(pin())).toEqual([pin()]);
  });

  it.each<[string, (h: ReturnType<typeof house>) => unknown]>([
    ["no parts", (h) => ({ ...h, parts: [] })],
    [`more than ${MAX_HOUSE_PARTS} parts`, (h) => ({ ...h, parts: Array.from({ length: MAX_HOUSE_PARTS + 1 }, () => h.parts[0]) })],
    ["a footprint of two corners", (h) => ({ ...h, parts: [{ ...h.parts[0], ring: [[0, 0], [1, 1]] }] })],
    [`a footprint of over ${MAX_HOUSE_RING} corners`, (h) => ({ ...h, parts: [{ ...h.parts[0], ring: Array.from({ length: MAX_HOUSE_RING + 1 }, (_, i) => [i, i % 2]) }] })],
    ["a footprint with no area", (h) => ({ ...h, parts: [{ ...h.parts[0], ring: [[0, 0], [1, 1], [2, 2]] }] })],
    ["a corner that is not a point", (h) => ({ ...h, parts: [{ ...h.parts[0], ring: [[0, 0], [1, "x"], [2, 2]] }] })],
    ["a ridge of one point", (h) => ({ ...h, parts: [{ ...h.parts[0], ridge: [[0, 0]] }] })],
    ["a role that is not text", (h) => ({ ...h, parts: [{ ...h.parts[0], role: 3 }] })],
    ["no lot", (h) => ({ ...h, lot: undefined })],
    ["a frontage of one point", (h) => ({ ...h, lot: { ...h.lot, frontage: [[0, 0]] } })],
    ["a croft that is not a ring", (h) => ({ ...h, lot: { ...h.lot, garden: [[0, 0]] } })],
    ["an unknown use", (h) => ({ ...h, use: "castle" })],
    ["an unknown zone", (h) => ({ ...h, zone: "slum" })],
    ["a shade past 1", (h) => ({ ...h, shade: 1.5 })],
    ["a date before the founding", (h) => ({ ...h, born: -0.1 })],
    ["a date beyond any city", (h) => ({ ...h, born: 9 })],
    [`a manor wider than ${MAX_HOUSE_SPAN} m`, (h) => ({ ...h, lot: { ...h.lot, ring: square(0, 0, MAX_HOUSE_SPAN + 1) } })],
  ])("with %s is dropped whole, not repaired (bug: a half-written house reached the generator)", (_name, spoil) => {
    expect(pins(pin({ house: spoil(house()) }), { id: "p", kind: "temple", x: 1, y: 1 })).toEqual([{ id: "p", kind: "temple", x: 1, y: 1 }]);
  });

  it("with no house is dropped: a house pin is its house (bug: a pin that clears a 12 m disc and stands nothing)", () => {
    expect(pins(pin({ house: undefined }))).toEqual([]);
  });

  it("is kept once for an id: the house is keyed by its pin", () => {
    expect(pins(pin(), pin({ x: 90 }))).toHaveLength(1);
  });

  it("keeps a croft and a date when they are sound", () => {
    const full = { ...house(), born: 0.3, lot: { ...house().lot, garden: square(0, 8, 4) } };
    expect(pins(pin({ house: full }))[0].house).toEqual(full);
  });
});

describe("a pin that is not a house", () => {
  it("loses a house it was written with (bug: a temple that carries a building)", () => {
    expect(pins({ id: "p", kind: "place", x: 1, y: 1, house: house() })).toEqual([{ id: "p", kind: "place", x: 1, y: 1 }]);
  });

  it("keeps the facing of a landmark and not of a pin that has none to give", () => {
    expect(pins({ id: "t", kind: "temple", x: 1, y: 1, angle: 0.2 })[0].angle).toBe(0.2);
    expect(pins({ id: "t", kind: "temple", x: 1, y: 1, angle: Infinity, locationId: "x" })[0].angle).toBeUndefined();
    expect(pins({ id: "t", kind: "temple", x: 1, y: 1, angle: 1e9 })[0].angle).toBeUndefined();
    expect(pins({ id: "g", kind: "gate", x: 1, y: 1, angle: 0.2 })[0].angle).toBeUndefined();
  });
});
