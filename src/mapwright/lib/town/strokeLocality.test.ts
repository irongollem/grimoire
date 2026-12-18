/*
 * A stroke moves nothing outside its reach, at every population (#1456, baseline.ts). brushTown.test.ts holds
 * the village and the town; this sweeps seeds and kinds of stroke and holds roads, walls, landmarks, houses,
 * squares, fields and woods beyond the reach to the stroke-free town, and the seam to be clean.
 *
 * Bug: the generator is a chain of searches, queues and whole-sheet counts, so a pond on the edge re-routed a
 * road, rippled the streets and moved the outer wall ring a kilometre away, at the sizes the slider reaches later.
 */
import { describe, expect, it, vi } from "vitest";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { blockAround, farChanges, housesUnderRoads, overlappingHouses, pondsBesideGreatRoad, recipe, roadsWithLongSteps, stroke, town, wallClashes } from "@/mapwright/lib/town/strokeKit";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import type { Point, TownStrokeKind } from "@/mapwright/public/types";

vi.setConfig({ testTimeout: 180_000 });

const POPULATIONS = [2600, 7200, 50000];
const SEEDS = [5, 7, 13, 21, 99];

/** Where each kind goes, metres from the middle of the town; turned a quarter more for each seed. */
const KINDS: [name: string, kind: TownStrokeKind, radius: number, offsets: Point[]][] = [
  ["a pond", "water", 25, [[280, -200], [300, -185]]],
  ["a brook", "river", 3, [[-300, -120], [-60, -100], [240, -140]]],
  ["a hill", "high", 80, [[-260, 260], [-240, 280]]],
  ["a forest patch", "forest", 40, [[250, 250], [300, 230]]],
  ["a cleared patch", "clear", 30, [[-290, -200], [-260, -220]]],
  ["a cliff", "cliff", 25, [[220, 250], [310, 200]]],
];
const turned = (offsets: Point[], quarters: number): Point[] =>
  offsets.map(([x, y]) => {
    let p: Point = [x, y];
    for (let i = 0; i < quarters; i++) p = [-p[1], p[0]];
    return p;
  });

const spread = SEEDS.flatMap((seed, n) =>
  KINDS.map(([name, kind, radius, offsets]) => ({
    name: `${name}, seed ${seed}`,
    seed,
    marks: () => [stroke(seed, kind, radius, ...turned(offsets, n % 4))],
  })),
);

/** Every kind painted beside the middle of the town, where it can cut the main river or take the market: the town's frame, wards and country must stay. */
const BESIDE_MIDDLE: Point[] = [[-200, -150], [-150, -180]];
const middle = [13, 99, 7, 21].flatMap((seed) =>
  KINDS.map(([name, kind, radius]) => ({
    name: `${name} beside the middle, seed ${seed}`,
    seed,
    marks: () => [stroke(seed, kind, Math.max(radius, 40), ...BESIDE_MIDDLE)],
  })),
);
const cases = [...spread, ...middle];

function changesAt(seed: number, marks: ReturnType<(typeof cases)[number]["marks"]>) {
  const painted = town(seed, marks);
  expect(painted).not.toEqual(town(seed));
  return POPULATIONS.flatMap((population) =>
    farChanges(town(seed), painted, marks, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
  );
}

describe("a stroke leaves the town's growth alone beyond its reach", () => {
  it.each(cases)("$name, from the village to the city of 50,000", ({ seed, marks }) => {
    expect(changesAt(seed, marks())).toEqual([]);
  });

  it.each([7, 21, 99])("two small ponds beside one great road, seed %i", (seed) => {
    // Bug: the road's whole span between the two ponds replaced by a chord through 14 houses (seed 7), or its far
    // vertices lost (seeds 21 and 99).
    expect(changesAt(seed, pondsBesideGreatRoad(seed))).toEqual([]);
  });

  it.each([
    ["a hill", 13, () => [stroke(13, "high", 80, [-260, 260], [-240, 280])]],
    ["a cleared patch", 7, () => [stroke(7, "clear", 40, [-290, -200], [-260, -220])]],
    // Bug: a keep (seed 7, 481_-147) and a keep 136 m out (seed 99) gone, because the kind re-sited inside the paint replaced the far one.
    ["a cleared patch beside the keep", 7, () => [stroke(7, "clear", 40, [100, -120], [140, -100])]],
  ] as const)("%s as the walls and landmarks first found it (seed %i)", (_name, seed, marks) => {
    // Bug: a hill dammed the main river into two pieces and `ground.side` read only the near piece, so every field,
    // wood and tree a kilometre away on that side flipped (seed 13: 5 fields, 1,185 wood trees, 16 lone trees).
    // Bug: a wall ring that moved 376 to 1,939 m and landmarks 67 to 353 m past the brush, because they were not woven.
    expect(changesAt(seed, marks())).toEqual([]);
  });

  it("two strokes, one reaching what the other reaches", () => {
    const marks = [stroke(21, "water", 25, [280, -200], [300, -185]), stroke(21, "water", 20, [330, -140], [350, -120])];
    expect(changesAt(21, marks)).toEqual([]);
  });
});

describe("a stroke beside a locked block", () => {
  it.each([5, 12])("a pond 400 m from a lock carried into seed %i's town leaves the town beyond its reach alone", (seed) => {
    // Bug: the lock's great road and the houses round it kept only inside the pond's reach, so the baseline the
    // painted run is held to was one the lock was not sited into.
    const into = seed + 1000;
    const lock = lockBlock(generateTown(recipe(seed)), blockAround(generateTown(recipe(seed)), 2800));
    const bare = town(into, [], [lock]);
    const [lx, ly] = ringCentroid(lock.ring);
    const [cx, cy] = bare.centre;
    const turn = Math.sqrt((ly - cy) * (ly - cy) + (lx - cx) * (lx - cx)) || 1;
    const at: Point = [Math.round(lx - ((ly - cy) / turn) * 400), Math.round(ly + ((lx - cx) / turn) * 400)];
    const marks = [{ id: "pond", kind: "water" as const, radius: 12, paths: [[at, [at[0] + 10, at[1] + 6] as Point]] }];
    const painted = town(into, marks, [lock]);
    expect(painted).not.toEqual(bare);
    const changes = POPULATIONS.flatMap((population) => farChanges(bare, painted, marks, bornForPopulation(population)).map((line) => `at ${population}: ${line}`));
    expect(changes).toEqual([]);
  });
});

describe("the seam of a painted town is clean", () => {
  it.each(cases)("$name: no two houses overlap and no road runs through one", ({ seed, marks }) => {
    // Bug: the baseline's houses and the painted run's meeting at the seam, built over one another or across a street.
    const painted = town(seed, marks());
    expect({ overlapping: overlappingHouses(painted), under: housesUnderRoads(painted) }).toEqual({ overlapping: [], under: [] });
  });

  it.each([7, 99])("two ponds beside one great road, seed %i: the woven street runs through no house", (seed) => {
    // Bug: the woven road (a chord across the town) through 15 houses (seed 7) and 10 (seed 99).
    const painted = town(seed, pondsBesideGreatRoad(seed));
    expect({ overlapping: overlappingHouses(painted), under: housesUnderRoads(painted) }).toEqual({ overlapping: [], under: [] });
  });
});

describe("the walls of a painted town", () => {
  it.each(cases)("$name: no step longer than the plain town's, no wall through a house, no wall across another", ({ seed, marks }) => {
    // Bug: woven walls spliced with no join: a 113 to 118 m step where the plain town's longest is 87 (seeds 1456 and 7),
    // a wall through a house (seed 13) and a wall across another (seed 1456).
    const plain = wallClashes(town(seed));
    const painted = wallClashes(town(seed, marks()));
    expect({ longest: Math.round(painted.longest) <= Math.round(plain.longest), crossings: painted.crossings, throughHouses: painted.throughHouses }).toEqual({
      longest: true,
      crossings: plain.crossings,
      throughHouses: plain.throughHouses,
    });
  });
});

describe("the streets of a painted town", () => {
  it("lay no straight chord across a forest patch the paint made, where the plain town has none", () => {
    // Bug: seed 7's street st-402_478_-425_489 went straight through the patch as one 182 m step, 16 to 101 m past the brush.
    const marks = [stroke(7, "forest", 30, [-300, 200], [-270, 220])];
    const plain = roadsWithLongSteps(town(7), 120);
    expect(roadsWithLongSteps(town(7, marks), 120).filter((id) => !plain.includes(id))).toEqual([]);
  });
});
