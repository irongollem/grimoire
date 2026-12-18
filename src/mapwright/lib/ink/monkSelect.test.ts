import { describe, expect, it } from "vitest";
import { rand01, stage } from "@/mapwright/lib/hash";
import { houseCentre, monkCrowd, monkLevel, monkRadius, selectElders, thin } from "@/mapwright/lib/ink/monkSelect";
import { generateTown } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { townAt } from "@/mapwright/lib/town/view";
import type { Building } from "@/mapwright/public/town";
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

/**
 * A town the generator has no say in: `count` houses on a jittered grid (a 10 m pitch, the lot size of a real
 * town), the oldest at the middle and each younger one further out, like a town that grew along its roads. The
 * Monk's own rules (how many elders stand, that a bigger town never thins a smaller one's houses) are asserted
 * on this, so a change to the town generator can never break them.
 */
const SIDE = 100;
const LOTS = (() => {
  const side = SIDE;
  const lots: { x: number; y: number }[] = [];
  for (let gx = 0; gx < side; gx++) {
    for (let gy = 0; gy < side; gy++) {
      const jx = rand01(1, stage("fixture.jx"), gx, gy) * 4 - 2;
      const jy = rand01(1, stage("fixture.jy"), gx, gy) * 4 - 2;
      lots.push({ x: gx * 10 + jx, y: gy * 10 + jy });
    }
  }
  const mid = (side * 10) / 2;
  const far = (l: { x: number; y: number }) => (l.x - mid) * (l.x - mid) + (l.y - mid) * (l.y - mid);
  lots.sort((a, b) => far(a) - far(b) || a.x - b.x || a.y - b.y);
  return lots;
})();

function fixtureTown(count: number): Building[] {
  return LOTS.slice(0, count).map((lot, i) => {
    const ring: Point[] = [[lot.x - 3, lot.y - 3], [lot.x + 3, lot.y - 3], [lot.x + 3, lot.y + 3], [lot.x - 3, lot.y + 3]];
    return {
      id: `h${i}`,
      lot: `l${i}`,
      use: "house",
      zone: "mid",
      born: i / 10000,
      shade: 0.5,
      parts: [{ ring, ridge: [[lot.x - 3, lot.y], [lot.x + 3, lot.y]], role: "house", born: i / 10000 }],
    };
  });
}

describe("the Monk's own rule, on a fixed town", () => {
  // A bigger fixture holds the smaller one's houses (the same `born`), so growing it is growing a town.
  const standing = (n: number): Set<string> => selectElders(fixtureTown(n), monkLevel(n), SEED) ?? new Set();
  const steps: number[] = [];
  for (let n = 300; n <= 7575; n = Math.round(n * 1.1)) steps.push(n);
  const sets = steps.map(standing);

  it("stands about this share of a town, and a city more houses than a small town", () => {
    // Bug: a radius curve fitted to one generator's towns: a city of 1,090 houses stood fewer than a town of 424
    // (245 against 275 with the old 33 m * n / (n + 535) curve), and the outer blocks read bare.
    // Measured on the fixture (deterministic): 424 houses 246 elders (0.58), 1,090 270 (0.25), 3,030 417 (0.14),
    // 7,575 852 (0.11). Looked at in pictures of real towns (inkMonk.test.ts) this is the density that reads right.
    const [small, mid, big, huge] = [424, 1090, 3030, 7575].map(standing);
    expect(small.size / 424).toBeGreaterThan(0.5);
    expect(small.size / 424).toBeLessThan(0.66);
    expect(mid.size / 1090).toBeGreaterThan(0.2);
    expect(mid.size / 1090).toBeLessThan(0.3);
    expect(big.size / 3030).toBeGreaterThan(0.1);
    expect(big.size / 3030).toBeLessThan(0.17);
    expect(huge.size / 7575).toBeGreaterThan(0.08);
    expect(huge.size / 7575).toBeLessThan(0.15);
    expect(mid.size).toBeGreaterThan(small.size * 0.9);
    expect(big.size).toBeGreaterThan(mid.size * 1.4);
    expect(huge.size).toBeGreaterThan(big.size * 1.8);
  });

  it("never brings back a house it has dropped as the town grows", () => {
    // Bug: the level following the view width: houses that stood vanished with the slider and came back later.
    const dropped = new Set<string>();
    for (let i = 1; i < sets.length; i++) {
      for (const id of sets[i - 1]) if (!sets[i].has(id)) dropped.add(id);
      expect([...sets[i]].filter((id) => dropped.has(id))).toEqual([]);
    }
    expect(dropped.size).toBeGreaterThan(50);
  });

  it("drops only a few of the houses that stood on a step of ten per cent more houses", () => {
    // Bug: a radius jumping between coarse levels, dropping a third of the town in one step.
    let worst = 0;
    for (let i = 1; i < sets.length; i++) {
      const lost = [...sets[i - 1]].filter((id) => !sets[i].has(id)).length / sets[i - 1].size;
      worst = Math.max(worst, lost);
    }
    // Measured 13.8% at the steepest step (a few hundred houses setting their first neighbourhoods); the coarse
    // levels this guards against lost a third. The limit is a sixth.
    expect(worst).toBeLessThanOrEqual(0.16);
  });
});
