/*
 * What a hamlet, a village and a town look like, through the whole generator (#1456, decision 6): a hamlet has
 * trails and about a dozen houses, a village has one lane with its houses along it, and blocks wait for the
 * town era. Measured on the model cut at the born time of a population, never by reading the population.
 */
import { describe, expect, it } from "vitest";
import { resample } from "@/mapwright/lib/polyline";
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

/**
 * The longest stretch of a great road through the village, past the market and within the built middle, with no
 * house within 25 m of it: what reads as a hole in the lane.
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
      bare = out < 30 || out > 170 || near ? 0 : bare + 2;
      longest = Math.max(longest, bare);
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

  it("has one lane through a village, at 300, 600 and 999 souls, and no blocks", () => {
    for (const { name, model } of towns) {
      for (const souls of [300, 600, 999]) {
        const { ids, vertices } = aboveTrail(model, souls);
        expect([...ids].length, `${name} ${souls}`).toBe(1);
        expect(vertices, `${name} ${souls}`).toBeGreaterThan(0);
        expect(townAt(model, bornForPopulation(souls)).blocks, `${name} ${souls}`).toHaveLength(0);
      }
    }
  });

  it("lines its great roads with houses that have gardens, at 600 souls", () => {
    // Bug: side streets built up as soon as the lane, so the village is a scatter with no street front, and
    // gardens cut off by the houses behind.
    for (const { name, model } of towns) {
      const at = townAt(model, bornForPopulation(600));
      const great = new Set(model.roads.filter((r) => r.kind === "arterial").map((r) => r.id));
      const share = (some: number) => some / at.lots.length;
      expect(share(at.lots.filter((l) => great.has(l.road)).length), name).toBeGreaterThanOrEqual(0.8);
      expect(share(at.lots.filter((l) => l.garden).length), name).toBeGreaterThanOrEqual(0.6);
      expect(longestBareStretch(model, at), name).toBeLessThanOrEqual(25);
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
