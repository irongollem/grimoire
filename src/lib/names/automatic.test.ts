import { describe, expect, it } from "vitest";
import { automaticCulture } from "./automatic";
import type { NameCulture } from "./types";

const culture = (id: string): NameCulture => ({ id, name: id, patterns: ["family"], parts: [] });
const COASTAL = culture("grimoire_names_coastal");
const PINNED = culture("pinned");
const SPECIES = culture("species");
const all = [PINNED, SPECIES, COASTAL];
const byId = (id: string) => all.find((c) => c.id === id) ?? null;
const base = { pins: [], speciesCultureId: null, biome: "coast" as const, era: "late medieval" as const, cultureById: byId, all };

describe("automaticCulture", () => {
  // Bug caught: a place's pin ignored in favour of the species or the grid.
  it("takes the nearest pin over the species", () => {
    const got = automaticCulture({ ...base, pins: [{ cultureId: "pinned", label: "Saltmere" }], speciesCultureId: "species" });
    expect(got).toMatchObject({ culture: PINNED, from: "pin", pinLabel: "Saltmere" });
  });

  // Bug caught: the species' own culture skipped for the biome's.
  it("takes the species' culture over the grid", () => {
    expect(automaticCulture({ ...base, speciesCultureId: "species" })).toMatchObject({ culture: SPECIES, from: "species" });
  });

  // Bug caught: a human on a coast not reading as Coastal (Coast · Late medieval, design frame 12).
  it("falls to the human grid for the biome and era", () => {
    expect(automaticCulture(base)).toMatchObject({ culture: COASTAL, from: "biome" });
  });

  // Bug caught: a pin to a culture that is no longer there leaving the card with no culture, or still claiming to come from the pin.
  it("falls back to the grid when the pinned culture is not switched on", () => {
    expect(automaticCulture({ ...base, pins: [{ cultureId: "gone", label: "Saltmere" }] })).toMatchObject({ culture: COASTAL, from: "biome" });
  });

  // Bug caught: a missing nearest pin stopping at the grid when a farther pin or the species is switched on.
  it("falls through a missing pin to the species, and to a farther pin", () => {
    expect(automaticCulture({ ...base, pins: [{ cultureId: "gone", label: "A" }], speciesCultureId: "species" })).toMatchObject({ culture: SPECIES, from: "species" });
    expect(automaticCulture({ ...base, pins: [{ cultureId: "gone", label: "A" }, { cultureId: "pinned", label: "B" }] })).toMatchObject({ culture: PINNED, from: "pin", pinLabel: "B" });
  });

  // Bug caught: no culture at all when the grid's book is off but another culture exists; null only when there are none.
  it("uses any culture there is when the grid's is missing, and null when there are none", () => {
    const only = [PINNED];
    expect(automaticCulture({ ...base, all: only, cultureById: (id) => only.find((c) => c.id === id) ?? null }).culture).toBe(PINNED);
    expect(automaticCulture({ ...base, all: [], cultureById: () => null }).culture).toBeNull();
  });
});
