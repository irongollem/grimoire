import { describe, expect, it } from "vitest";
import { pinsFromPlaceChain, resolveCulture } from "./resolve";

const base = { pins: [], speciesCultureId: null, biome: "coast" as const, era: "late medieval" as const, exists: () => true };

describe("resolveCulture", () => {
  it("takes the first non-null pin and reports its label", () => {
    const r = resolveCulture({ ...base, pins: [{ cultureId: null, label: "Room" }, { cultureId: "x", label: "Saltmere" }, { cultureId: "y", label: "Realm" }], speciesCultureId: "sp" });
    expect(r).toEqual({ cultureId: "x", from: "pin", pinLabel: "Saltmere" });
  });
  it("falls to the species when no pin pins", () => {
    expect(resolveCulture({ ...base, pins: [{ cultureId: null, label: "a" }], speciesCultureId: "sp" })).toEqual({ cultureId: "sp", from: "species" });
  });
  it("falls to the human grid, and to grassland when the biome is unknown", () => {
    expect(resolveCulture(base)).toEqual({ cultureId: "grimoire_names_coastal", from: "biome" });
    expect(resolveCulture({ ...base, biome: null, era: "classical" })).toEqual({ cultureId: "grimoire_names_sandreach", from: "biome" });
  });
});

describe("resolveCulture falls through to what exists", () => {
  const has = (...ids: string[]) => (id: string) => ids.includes(id);
  // Bug caught: a dead nearest pin ending the search, so a live pin higher up was never reached.
  it("passes over a pin whose culture is missing to the next pin, and labels it", () => {
    const pins = [{ cultureId: "gone", label: "Saltmere" }, { cultureId: "coastal", label: "Realm" }];
    expect(resolveCulture({ ...base, pins, exists: has("coastal") })).toEqual({ cultureId: "coastal", from: "pin", pinLabel: "Realm" });
  });
  // Bug caught: a dead pin shadowing the species' own culture.
  it("passes over a missing pin to the species", () => {
    expect(resolveCulture({ ...base, pins: [{ cultureId: "gone", label: "a" }], speciesCultureId: "elvish", exists: has("elvish") })).toEqual({ cultureId: "elvish", from: "species" });
  });
  // Bug caught: a dead species culture winning over the grid.
  it("falls to the grid when pin and species are both missing", () => {
    expect(resolveCulture({ ...base, pins: [{ cultureId: "gone", label: "a" }], speciesCultureId: "also-gone", exists: () => false })).toEqual({ cultureId: "grimoire_names_coastal", from: "biome" });
  });
  it("still takes the nearest pin when every culture is there", () => {
    const pins = [{ cultureId: "near", label: "A" }, { cultureId: "far", label: "B" }];
    expect(resolveCulture({ ...base, pins, exists: () => true })).toMatchObject({ cultureId: "near", pinLabel: "A" });
  });
});

describe("pinsFromPlaceChain", () => {
  const place = (id: string, parent: string | null, pin: string | null) => ({ id, name: id.toUpperCase(), parent_id: parent, name_culture_id: pin });
  it("lists the place then its ancestors, nearest first, with names as labels", () => {
    const m = new Map([place("a", "b", null), place("b", "c", "k"), place("c", null, null)].map((x) => [x.id, x]));
    expect(pinsFromPlaceChain(m.get("a")!, m)).toEqual([
      { cultureId: null, label: "A" },
      { cultureId: "k", label: "B" },
      { cultureId: null, label: "C" },
    ]);
  });
  it("stops on a cycle and on a missing parent", () => {
    const m = new Map([place("a", "b", null), place("b", "a", null)].map((x) => [x.id, x]));
    expect(pinsFromPlaceChain(m.get("a")!, m)).toHaveLength(2);
    expect(pinsFromPlaceChain(place("z", "gone", null), new Map())).toHaveLength(1);
  });
});
