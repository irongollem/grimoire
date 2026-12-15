import { describe, expect, it } from "vitest";
import { pinsFromPlaceChain, resolveCulture } from "./resolve";

const base = { pins: [], speciesCultureId: null, biome: "coast" as const, era: "late medieval" as const };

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
