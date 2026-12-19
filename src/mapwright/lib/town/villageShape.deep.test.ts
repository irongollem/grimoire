/*
 * What a hamlet, a village and a town look like, through the whole generator (#1456, decision 6): a hamlet has
 * trails and about a dozen houses, a village is a compact cluster of houses along several short lanes round its
 * green (the approved canvas, measured on its own generator: at 600 souls 82 houses, 90% of them within 133 to
 * 190 m of the centre, a reach 13 to 18 times the root of the house count, and 6 to 13 lanes with four houses or
 * more), and blocks wait for the town era. Measured on the model cut at the born time of a population, never by
 * reading the population.
 */
import { describe, expect, it } from "vitest";
import { nearestOnPolyline, resample } from "@/mapwright/lib/polyline";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { testGround } from "@/mapwright/lib/town/testGround";
import { townAt } from "@/mapwright/lib/town/view";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

const recipe = (seed: number): TownRecipe => ({
  seed,
  strokes: [],
  pins: [],
  population: 600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const SEEDS = [7, 11, 23, 31];
const flat = testGround({ river: { y: 60, halfWidth: 12 } });
const towns: { name: string; model: TownModel }[] = SEEDS.flatMap((seed) => [
  { name: `flat ${seed}`, model: townOnGround(recipe(seed), flat) },
  { name: `land ${seed}`, model: generateTown(recipe(seed)) },
]);

/** Ids of the roads with a vertex above a trail at the moment, and how many vertices. */
function aboveTrail(model: TownModel, souls: number) {
  const t = bornForPopulation(souls);
  const ids = new Set<string>();
  let vertices = 0;
  for (const road of model.roads) {
    road.points.forEach((_, i) => {
      if (road.since[1][i] <= t) {
        vertices++;
        ids.add(road.id);
      }
    });
  }
  return { ids, vertices };
}

/** Roads with four houses or more along them: the lanes a village is made of. */
function housedRoads(at: TownModel): number {
  const per = new Map<string, number>();
  for (const lot of at.lots) per.set(lot.road, (per.get(lot.road) ?? 0) + 1);
  return [...per.values()].filter((n) => n >= 4).length;
}

/** How far out 90% of the houses stand from the centre, over the root of their count: a round cluster's reach. */
function reachOf(model: TownModel, at: TownModel): number {
  const [cx, cy] = model.centre;
  const out = at.buildings
    .map((b) => ringCentroid(b.parts[0].ring))
    .map(([x, y]) => Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)))
    .sort((a, b) => a - b);
  return out[Math.floor(out.length * 0.9)] / Math.sqrt(out.length);
}

/**
 * The longest stretch of a great road through the village, past the market and within the built middle, with no
 * house within 25 m of it and a house beyond it: what reads as a hole in the lane.
 */
function longestBareStretch(model: TownModel, at: TownModel): number {
  const [cx, cy] = model.centre;
  const houses = at.buildings.map((b) => ringCentroid(b.parts[0].ring));
  const used = new Set(at.lots.map((l) => l.road));
  let longest = 0;
  for (const road of model.roads.filter((r) => r.kind === "arterial" && used.has(r.id))) {
    let bare = 0;
    for (const [x, y] of resample(road.points, 2)) {
      const out = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      const near = houses.some(([hx, hy]) => (x - hx) * (x - hx) + (y - hy) * (y - hy) <= 625);
      // A hole has a house at each end: the road running out past the last house of the cluster is its edge.
      if (near && out <= 170) longest = Math.max(longest, bare);
      bare = out < 30 || out > 170 || near ? 0 : bare + 2;
    }
  }
  return longest;
}

describe("a place before the town era", () => {
  it("has trails only and about a dozen houses at 90 souls", () => {
    // Bug: side roads were promoted to lanes from the village era, and tracks closed into blocks.
    for (const { name, model } of towns) {
      const at = townAt(model, bornForPopulation(90));
      expect(aboveTrail(model, 90).vertices, name).toBe(0);
      expect(at.blocks, name).toHaveLength(0);
      expect(at.buildings.length, name).toBeGreaterThanOrEqual(8);
      expect(at.buildings.length, name).toBeLessThanOrEqual(20);
    }
  });

  it("has several short lanes through a village, at 300, 600 and 999 souls, and no blocks", () => {
    // Bug: a village with one lane and two or three long arms, the side streets left empty until the town era.
    // The canvas has 3 to 6 roads with four houses or more at 300 souls, 6 to 13 at 600.
    const want = new Map([[300, 3], [600, 6], [999, 9]]);
    for (const { name, model } of towns) {
      for (const souls of [300, 600, 999]) {
        const at = townAt(model, bornForPopulation(souls));
        expect(aboveTrail(model, souls).vertices, `${name} ${souls}`).toBeGreaterThan(0);
        expect(housedRoads(at), `${name} ${souls}`).toBeGreaterThanOrEqual(want.get(souls) as number);
        expect(at.blocks, `${name} ${souls}`).toHaveLength(0);
      }
    }
  });

  it("is a compact cluster round its centre at 600 and 999 souls, not arms", () => {
    // Bug: side streets waited for the town era, so the houses ran out along two or three great roads: 90% of
    // them 340 m out at 600 souls (a reach of 36 to 42 times the root of the count). The canvas: 13 to 20.
    for (const { name, model } of towns) {
      for (const souls of [600, 999]) {
        expect(reachOf(model, townAt(model, bornForPopulation(souls))), `${name} ${souls}`).toBeLessThanOrEqual(22);
      }
    }
  });

  it("lines streets that are drawn with houses that have gardens, at 600 souls", () => {
    // Bug: a scatter with no street front, and gardens cut off by the houses behind. The canvas shows a croft
    // behind one house in four; the old village's 6 in 10 was its long arms.
    for (const { name, model } of towns) {
      const at = townAt(model, bornForPopulation(600));
      const share = (some: number) => some / at.lots.length;
      expect(share(at.lots.filter((l) => l.garden).length), name).toBeGreaterThanOrEqual(0.45);
      expect(longestBareStretch(model, at), name).toBeLessThanOrEqual(25);
    }
    // The flat test ground's coarse reach grid cannot say which street a house has to draw.
    for (const { name, model } of towns.filter((t) => t.name.startsWith("land"))) {
      const at = townAt(model, bornForPopulation(600));
      const fronted = at.buildings.filter((b) => {
        const [x, y] = ringCentroid(b.parts[0].ring);
        return at.roads.some((r) => nearestOnPolyline(r.points, x, y).distance <= 16);
      });
      expect(fronted.length / at.buildings.length, name).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("holds back what only a town has: a stone keep, a hall, a guildhall, docks and a market", () => {
    // Bug: all of them standing at 600 souls because their ground was reached, a village with a market hall.
    const built = (at: TownModel) => [
      ...at.landmarks.map((l) => l.stages[l.stages.length - 1].form),
      ...at.squares.map((s) => s.stages[s.stages.length - 1].kind),
    ];
    for (const { name, model } of towns) {
      const village = built(townAt(model, bornForPopulation(999)));
      for (const form of ["keep", "hall", "guildhall", "docks", "market"]) expect(village, `${name} ${form}`).not.toContain(form);
      const town = built(townAt(model, bornForPopulation(20000)));
      for (const form of ["keep", "hall", "market"]) expect(town, `${name} ${form}`).toContain(form);
    }
  });

  it("has a well or a green by 300 souls", () => {
    for (const { name, model } of towns) {
      const at = townAt(model, bornForPopulation(300));
      const well = at.landmarks.some((l) => l.kind === "well");
      expect(well || at.squares.length > 0, name).toBe(true);
    }
  });

  it("gets blocks and more than one road above a trail once it is a town", () => {
    for (const { name, model } of towns) {
      expect(townAt(model, bornForPopulation(1500)).blocks.length, name).toBeGreaterThan(0);
      expect(aboveTrail(model, 1500).ids.size, name).toBeGreaterThan(1);
    }
  });
});
