/*
 * The small open places and suburbs in a whole town: what settlement.ts finds has to reach the model, and reach
 * it clear of houses and walls.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { pointInRing, ringCentroid, segmentHit } from "@/mapwright/lib/town/geom";
import { generateTown, townOnGround } from "@/mapwright/lib/town/generate";
import { testGround } from "@/mapwright/lib/town/testGround";
import { MAX_BORN } from "@/mapwright/lib/town/params";
import type { TownLock, Square, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe = (seed: number, locks: TownLock[] = []): TownRecipe => ({
  seed,
  strokes: [],
  pins: [],
  population: 50000,
  order: null,
  sprawl: 0.5,
  fortification: 0.8,
  greenery: 0.5,
  locks,
});

/** The open places of a town: every square but the market place, which stands at its centre. */
function openPlaces(town: TownModel): Square[] {
  return town.squares.filter((square) => {
    const [x, y] = ringCentroid(square.stages[0].ring);
    return Math.hypot(x - town.centre[0], y - town.centre[1]) > 100;
  });
}

const crosses = (a: readonly Point[], b: readonly Point[]) =>
  a.some(([x, y]) => pointInRing(b, x, y)) ||
  b.some(([x, y]) => pointInRing(a, x, y)) ||
  a.some((p, i) => b.some((r, j) => segmentHit(p, a[(i + 1) % a.length], r, b[(j + 1) % b.length]) !== null));

describe.each([2, 3, 4, 7])("the open places of a 50,000 town, seed %i", (seed) => {
  let town: TownModel;
  beforeAll(() => {
    town = generateTown(recipe(seed));
  }, 60_000);

  it("are in the model, with room between the houses past the old core", () => {
    // Bug: settlement.ts found the places and the generator never put them on the map.
    const out = openPlaces(town).filter((square) => {
      const [x, y] = ringCentroid(square.stages[0].ring);
      return Math.hypot(x - town.centre[0], y - town.centre[1]) > 210;
    });
    expect(out.length).toBeGreaterThanOrEqual(6);
    for (const square of out) expect(square.stages[0].born).toBeLessThanOrEqual(MAX_BORN);
  });

  it("have no wall through them", () => {
    // Bug: a wall drawn across a churchyard.
    const runs = town.walls.flatMap((wall) => wall.runs);
    const through = openPlaces(town).filter(({ stages: [{ ring }] }) =>
      runs.some((run) =>
        run.slice(1).some((b, i) =>
          ring.some((p, j) => segmentHit(run[i], b, p, ring[(j + 1) % ring.length]) !== null),
        ),
      ),
    );
    expect(through.map((s) => s.id)).toEqual([]);
  });

  it("have no house standing in them", () => {
    // Bug: a market with houses built over it.
    const parts = town.buildings.flatMap((b) => b.parts.map((part) => part.ring));
    const built = openPlaces(town).filter(({ stages: [{ ring }] }) => parts.some((part) => crosses(ring, part)));
    expect(built.map((s) => s.id)).toEqual([]);
  });
});

it("names a suburb round a small centre, away from every gate and bridge", () => {
  // Bug: the generator never told the wards about the small centres along the roads.
  const town = generateTown(recipe(7));
  const gates = town.walls.flatMap((wall) => wall.gates.map((gate) => gate.at));
  if (town.crossing) gates.push(town.crossing);
  const far = town.wards.filter(
    (ward) => ward.kind === "suburb" && gates.every(([x, y]) => Math.hypot(ward.seed[0] - x, ward.seed[1] - y) > 200),
  );
  expect(far.length).toBeGreaterThan(0);
}, 60_000);

it("lays no new open place under a house a lock holds", () => {
  // Bug: a redrawn town put a green under a locked house standing just outside the green's middle.
  const free = townOnGround(recipe(7), testGround());
  const [first] = openPlaces(free);
  const [x, y] = ringCentroid(first.stages[0].ring);
  const nx = x + 7;
  const ring: Point[] = [[nx - 3, y - 3], [nx + 3, y - 3], [nx + 3, y + 3], [nx - 3, y + 3]];
  const house: TownLock["buildings"][number] = {
    id: "held-house",
    lot: "held-lot",
    born: 0.2,
    use: "house",
    zone: "mid",
    shade: 0,
    parts: [{ born: 0.2, role: "house", ring, ridge: [ring[0], ring[1]] }],
  };
  const lock: TownLock = {
    id: "held",
    ring,
    roads: [],
    lots: [],
    buildings: [house],
    landmarks: [],
    squares: [],
    trees: [],
    names: {},
    walls: [],
  };
  const locked = townOnGround(recipe(7, [lock]), testGround());
  expect(locked.squares.map((s) => s.id)).not.toContain(first.id);
}, 60_000);

it("paves nothing on a spot brushed empty, however small", () => {
  // Bug: a green laid over a dab of the clear brush that falls between the settlement's grid points.
  const [first] = openPlaces(townOnGround(recipe(7), testGround()));
  const [x, y] = ringCentroid(first.stages[0].ring);
  const ground = { ...testGround(), clear: (px: number, py: number) => (Math.hypot(px - x, py - y) < 3 ? 1 : 0) };
  const town = townOnGround(recipe(7), ground);
  expect(town.squares.filter((s) => s.stages.some((stage) => pointInRing(stage.ring, x, y)))).toEqual([]);
}, 60_000);
