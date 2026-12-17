import { describe, expect, it } from "vitest";
import { houseCentre, MONK_RADIUS, monkLevel, selectElders, thin } from "@/mapwright/lib/ink/monkSelect";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { townAt } from "@/mapwright/lib/town/view";
import type { Point } from "@/mapwright/public/types";

const model = generateTown({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const SEED = 7;
const bornOf = new Map(model.buildings.map((b) => [b.id, b.born]));

describe("monkLevel", () => {
  it("reads metres, in steps", () => {
    // Bug: levels chosen from pixels, so a bigger canvas would thin the same town differently.
    expect([400, 760, 761, 1100, 1101, 2400, 3800, 6000].map(monkLevel)).toEqual([0, 0, 1, 1, 2, 3, 4, 5]);
  });
});

describe("selectElders", () => {
  it("leaves every house standing at level 0", () => {
    // Bug: thinning a close view, where every house is large enough to see.
    expect(selectElders(model.buildings, 0, SEED)).toBeNull();
  });

  it("is the same set whether the town is cut by time first or after", () => {
    // Bug: elders chosen from what the slider shows, so a house flickers in and out as the town grows.
    const all = selectElders(model.buildings, 2, SEED);
    for (const souls of [600, 1400, 2600]) {
      const t = bornForPopulation(souls);
      const now = selectElders(townAt(model, t).buildings, 2, SEED);
      const filtered = new Set([...(all ?? [])].filter((id) => bornOf.get(id)! <= t));
      expect([...(now ?? [])].sort()).toEqual([...filtered].sort());
    }
  });

  it("only drops houses as the view widens", () => {
    // Bug: each level choosing afresh, so zooming out shows houses the closer level had hidden.
    const [one, two, three] = ([1, 2, 3] as const).map((level) => selectElders(model.buildings, level, SEED) ?? new Set<string>());
    expect([...two].every((id) => one.has(id))).toBe(true);
    expect([...three].every((id) => two.has(id))).toBe(true);
    expect(two.size).toBeLessThan(one.size);
    expect(three.size).toBeLessThan(two.size);
    expect(one.size).toBeLessThan(model.buildings.length);
  });

  it("keeps no two houses within the radius of their level", () => {
    // Bug: a neighbourhood drawn as a solid mass of houses, the clogged city.
    for (const level of [1, 2, 3] as const) {
      const elders = selectElders(model.buildings, level, SEED);
      const kept = model.buildings.filter((b) => elders?.has(b.id));
      const centres = kept.map(houseCentre);
      const r = MONK_RADIUS[level];
      let nearest = Infinity;
      for (let i = 0; i < centres.length; i++) {
        for (let j = i + 1; j < centres.length; j++) {
          nearest = Math.min(nearest, Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]));
        }
      }
      expect(nearest).toBeGreaterThanOrEqual(r);
    }
  });

  it("does not depend on the order the houses are listed in", () => {
    // Bug: a tie decided by list order, so a different cull of the same town moved the elders.
    const forward = selectElders(model.buildings, 2, SEED);
    const shuffled = [...model.buildings].sort((a, b) => (a.id < b.id ? 1 : -1));
    expect([...(selectElders(shuffled, 2, SEED) ?? [])].sort()).toEqual([...(forward ?? [])].sort());
  });

  it("keeps the oldest house of a neighbourhood, not a young one", () => {
    // Bug: elders picked by position alone, so a new house could stand where an old one had been.
    const kept = selectElders(model.buildings, 1, SEED);
    const born = (id: string) => bornOf.get(id)!;
    const first = [...model.buildings].sort((a, b) => a.born - b.born)[0];
    expect(kept?.has(first.id)).toBe(true);
    const youngest = Math.max(...[...(kept ?? [])].map(born));
    expect(youngest).toBeGreaterThan(born(first.id));
  });
});

describe("thin", () => {
  it("keeps the first of each crowd and all of a spread", () => {
    // Bug: a wall's towers all stood from far away, a picket fence of glyphs.
    const row: Point[] = Array.from({ length: 10 }, (_, i) => [i * 10, 0]);
    expect(thin(row, (p) => p, 26).map((p) => p[0])).toEqual([0, 30, 60, 90]);
    expect(thin(row, (p) => p, 0)).toHaveLength(10);
  });
});
