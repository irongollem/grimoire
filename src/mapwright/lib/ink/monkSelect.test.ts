import { describe, expect, it } from "vitest";
import { houseCentre, monkCrowd, monkLevel, monkRadius, selectElders, thin } from "@/mapwright/lib/ink/monkSelect";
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
  it("follows the number of houses and only ever rises with it", () => {
    // Bug: the level chosen from the view width, which jumps when the frame is re-chosen, so houses that stood
    // vanished with the slider and came back a step later.
    expect(monkLevel(40)).toBe(0);
    const counts = Array.from({ length: 60 }, (_, i) => 50 + i * i * 3);
    const levels = counts.map(monkLevel);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(levels.at(-1)).toBeGreaterThan(100);
    expect(monkCrowd(40)).toBe(0);
    expect(monkCrowd(5000)).toBe(1);
  });

  it("makes each level's radius a small step over the one before, so a step costs few houses", () => {
    // Bug: five coarse levels, each dropping a third of the town at once.
    for (const level of [2, 20, 90]) expect(monkRadius(level + 1) / monkRadius(level)).toBeLessThan(1.02);
  });
});

describe("selectElders", () => {
  it("leaves every house standing at level 0", () => {
    // Bug: thinning a close view, where every house is large enough to see.
    expect(selectElders(model.buildings, 0, SEED)).toBeNull();
  });

  it("is the same set whether the town is cut by time first or after", () => {
    // Bug: elders chosen from what the slider shows, so a house flickers in and out as the town grows.
    const all = selectElders(model.buildings, 40, SEED);
    for (const souls of [600, 1400, 2600]) {
      const t = bornForPopulation(souls);
      const now = selectElders(townAt(model, t).buildings, 40, SEED);
      const filtered = new Set([...(all ?? [])].filter((id) => bornOf.get(id)! <= t));
      expect([...(now ?? [])].sort()).toEqual([...filtered].sort());
    }
  });

  it("only drops houses as the level rises", () => {
    // Bug: each level choosing afresh, so a higher level shows houses the lower one had hidden.
    const [one, two, three] = ([30, 50, 70]).map((level) => selectElders(model.buildings, level, SEED) ?? new Set<string>());
    expect([...two].every((id) => one.has(id))).toBe(true);
    expect([...three].every((id) => two.has(id))).toBe(true);
    expect(two.size).toBeLessThan(one.size);
    expect(three.size).toBeLessThan(two.size);
    expect(one.size).toBeLessThan(model.buildings.length);
  });

  it("keeps no two houses within the radius of their level", () => {
    // Bug: a neighbourhood drawn as a solid mass of houses, the clogged city.
    for (const level of [30, 50, 70]) {
      const elders = selectElders(model.buildings, level, SEED);
      const kept = model.buildings.filter((b) => elders?.has(b.id));
      const centres = kept.map(houseCentre);
      const r = monkRadius(level);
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
    const forward = selectElders(model.buildings, 40, SEED);
    const shuffled = [...model.buildings].sort((a, b) => (a.id < b.id ? 1 : -1));
    expect([...(selectElders(shuffled, 40, SEED) ?? [])].sort()).toEqual([...(forward ?? [])].sort());
  });

  it("keeps the oldest house of a neighbourhood, not a young one", () => {
    // Bug: elders picked by position alone, so a new house could stand where an old one had been.
    const kept = selectElders(model.buildings, 30, SEED);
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

describe("a town growing along the slider", { timeout: 120_000 }, () => {
  const city = generateTown({ seed: 7, strokes: [], pins: [], population: 50000, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] });
  const standing: Set<string>[] = [];
  for (let souls = 600; souls <= 50000; souls = Math.round(souls * 1.1)) {
    const { buildings, dwellingBorn } = townAt(city, bornForPopulation(souls));
    standing.push(selectElders(buildings, monkLevel(dwellingBorn.length), SEED) ?? new Set(buildings.map((b) => b.id)));
  }

  it("never brings back a house it has dropped", () => {
    // Bug: the level following the view width, which narrows on a re-frame: seed 7 lost 49 of 156 houses at
    // 1100 to 1300 souls and got them back at 1350 to 1400.
    const dropped = new Set<string>();
    for (let i = 1; i < standing.length; i++) {
      for (const id of standing[i - 1]) if (!standing[i].has(id)) dropped.add(id);
      expect([...standing[i]].filter((id) => dropped.has(id))).toEqual([]);
    }
    expect(dropped.size).toBeGreaterThan(300);
  });

  it("drops a few of the houses that stood on a step of ten per cent more souls, never a third", () => {
    // Bug: the radius jumping between five coarse levels: 49 of 156 houses (31%) gone in one step.
    let worst = 0;
    for (let i = 1; i < standing.length; i++) {
      const lost = [...standing[i - 1]].filter((id) => !standing[i].has(id)).length / standing[i - 1].size;
      worst = Math.max(worst, lost);
    }
    // Measured 8% at the steepest (a town of a few hundred houses setting its first neighbourhoods).
    expect(worst).toBeLessThanOrEqual(0.1);
  });
});

