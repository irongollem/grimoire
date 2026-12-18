/*
 * A road or a bridge the DM drew moves nothing beyond its reach, at every population (#1456, baseline.ts). The town
 * is grown twice, as if nothing had been drawn and as it was drawn, and the drawn run is kept only within the
 * reach of the lines (baseline.ts: DRAWN_REACH and the seam round them). Beyond it the plain town stands, up to the city of
 * 50,000: buildings, lots, roads, landmarks, squares, walls, fields and woods.
 *
 * Bug: a drawn lane re-routed a street, shifted the outer wall and re-ranked the growth a kilometre away.
 */
import { describe, expect, it, vi } from "vitest";
import { baselineRecipe, drawnLines, drawnReach, DRAWN_REACH, reachOf } from "@/mapwright/lib/town/baseline";
import { at, channel, recipeOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import { farChanges } from "@/mapwright/lib/town/localityKit";
import { housesUnderRoads, overlappingHouses } from "@/mapwright/lib/town/strokeKit";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Drawn, Point } from "@/mapwright/public/types";

/**
 * The seam the painted run is kept for past a line's reach, and the metres beyond that the test starts looking: a
 * house is the painted run's by its centre, and its lot with its garden runs some thirty metres from it.
 */
const SEAM = 100;
const MARGIN = 40;
const POPULATIONS = [600, 2600, 7200, 20000, 50000];

vi.setConfig({ testTimeout: 240_000 });

const lane = (seed: number, id: string, ...offsets: Point[]): Drawn["roads"][number] => ({ id, class: "lane", points: at(seed, ...offsets) });

/** Beyond every drawn line's reach, and every brush stroke's: the stroke in a case is not what is being tested. */
const farFrom = (recipe: TownRecipe) => {
  const lines = [
    ...drawnLines(recipe),
    ...recipe.strokes.flatMap((stroke) => stroke.paths.map((path) => ({ path, reach: stroke.radius + SEAM }))),
  ];
  return ([x, y]: Point) => lines.every(({ path, reach }) => nearestOnPolyline(path, x, y).distance > reach + MARGIN);
};

describe("a drawn road or bridge leaves the town's growth alone beyond its reach", () => {
  it.each([
    ["a lane across the north", 7, () => recipeOf(7, [], { roads: [lane(7, "a", [-300, -120], [-100, -135], [300, -110])] })],
    ["an avenue in the south-east", 99, () => recipeOf(99, [], { roads: [{ ...lane(99, "a", [150, 150], [350, 330]), class: "avenue" as const }] })],
    [
      "a lane over a channel by a bridge",
      21,
      () =>
        recipeOf(21, [channel(21, 60, -260, -100)], {
          roads: [lane(21, "a", [-220, -180], [300, -180])],
          bridges: [{ id: "b", from: at(21, [30, -180])[0], to: at(21, [90, -180])[0] }],
        }),
    ],
  ] as const)("%s, from the village to the city of 50,000", (_name, seed, make) => {
    const recipe = make();
    const plain = townOf(recipeOf(seed, recipe.strokes));
    const drawn = townOf(recipe);
    expect(drawn.roads.length).toBeGreaterThan(plain.roads.length);
    const far = farFrom(recipe);
    const changes = POPULATIONS.flatMap((population) =>
      farChanges(plain, drawn, far, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
    );
    expect(changes).toEqual([]);
  });
});

describe("the reach of what was drawn", () => {
  const recipe = recipeOf(7, [], {
    roads: [{ id: "r", class: "lane", points: [[0, 0], [200, 0]] }],
    walls: [{ id: "w", kind: "stone", closed: true, points: [[0, 1000], [200, 1000], [200, 1200]] }],
    bridges: [{ id: "b", from: [0, 2000], to: [100, 2000] }],
    districts: [{ id: "d", name: "Slums", ring: [[0, 3000], [200, 3000], [200, 3200], [0, 3200]] }],
  });
  const reach = drawnReach(recipe);
  const edge = DRAWN_REACH + SEAM;

  it.each([
    ["road", [100, 0]],
    ["wall", [100, 1000]],
    ["bridge", [50, 2000]],
    ["district's ring", [100, 3000]],
  ] as const)("a %s is reached on its line and within its buffer, and not past it", (_name, [x, y]) => {
    // Bug: one kind of drawn feature left out of the reach, so what it moves is kept from the painted run.
    expect(reach([x, y])).toBe(true);
    expect(reach([x, y + edge - 1])).toBe(true);
    expect(reach([x, y - edge - 1])).toBe(false);
  });

  it("a closed wall's closing side is reached, an open one's is not", () => {
    // Bug: the ring of a closed wall or a district left open, so the last side's town is the plain one.
    const wall = (closed: boolean) =>
      drawnReach(recipeOf(7, [], { walls: [{ id: "w", kind: "stone", closed, points: [[0, 1000], [0, 1600], [600, 1600]] }] }));
    expect(wall(true)([300, 1300])).toBe(true);
    expect(wall(false)([300, 1300])).toBe(false);
  });

  it("is the reach the town is woven by, together with any brush stroke's", () => {
    const stroked = recipeOf(7, [channel(7, 0, -300, -100)], { roads: [{ id: "r", class: "lane", points: [[5000, 5000], [5100, 5000]] }] });
    const [x, y] = at(7, [0, -200])[0];
    expect(reachOf(stroked)([x, y])).toBe(true);
    expect(reachOf(stroked)([5050, 5000 + edge - 1])).toBe(true);
    expect(reachOf(stroked)([5050, 5000 + edge + 1])).toBe(false);
  });

  it("the baseline never sees a drawn feature of any kind", () => {
    // Bug: a drawn wall or district left in the baseline, which then holds the very thing that was drawn beyond its reach.
    const base = baselineRecipe(recipe);
    expect(base).not.toBeNull();
    expect(base?.drawn).toBeUndefined();
  });
});

describe("a drawn road with the brush in the same town", () => {
  it("each moves nothing beyond its own reach", () => {
    const recipe = recipeOf(7, [channel(7, 100, 120, 320)], { roads: [lane(7, "a", [-350, -120], [-100, -135], [300, -110])] });
    const plain = townOf(recipeOf(7));
    const both = townOf(recipe);
    const far = farFrom(recipe);
    const changes = [2600, 20000].flatMap((population) =>
      farChanges(plain, both, far, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
    );
    expect(changes).toEqual([]);
  });
});

describe("the seam of a town with a road drawn in it is clean", () => {
  it.each<[number, Point[]]>([
    [7, [[-300, -120], [-100, -135], [300, -110]]],
    [99, [[150, 150], [350, 330]]],
  ])("seed %i: no two houses overlap and no street runs through one", (seed, offsets) => {
    // Bug: the plain town's houses meeting the drawn run's at the seam, built over one another or across the road.
    const model = townOf(recipeOf(seed, [], { roads: [{ id: "a", class: "street", points: at(seed, ...offsets) }] }));
    expect({ overlapping: overlappingHouses(model), under: housesUnderRoads(model) }).toEqual({ overlapping: [], under: [] });
  });
});

/** `count` vertices of the outer ring's longest run from `from`, pushed `out` metres from the centre: a stretch a DM would redraw. */
function stretchOfOuter(seed: number, from: number, count: number, out: number): Point[] {
  const plain = townOf(recipeOf(seed));
  const ring = plain.walls.find((w) => w.ring === 2 && w.drawnId === undefined);
  const run = (ring?.runs ?? []).reduce((a, b) => (b.length > a.length ? b : a), [] as Point[]);
  const [cx, cy] = plain.centre;
  return run.slice(from, from + count).map(([x, y]): Point => {
    const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
    return [x + ((x - cx) / d) * out, y + ((y - cy) / d) * out];
  });
}

describe("a drawn wall or district leaves the town's growth alone beyond its reach", () => {
  it.each([7, 21, 99, 1456, 13])(
    "an open stone wall and a district, from the village to the city of 20,000 (seed %i)",
    (seed) => {
      // Bug: a redrawn stretch of wall re-sited a ring, a road or a house a kilometre from it; a district re-warded the town.
      const wall = { id: "w", kind: "stone" as const, closed: false, points: stretchOfOuter(seed, 3, 6, 25) };
      const [cx, cy] = townOf(recipeOf(seed)).centre;
      const ring: Point[] = [[cx - 60, cy - 60], [cx + 90, cy - 60], [cx + 90, cy + 80], [cx - 60, cy + 80]];
      const recipe = recipeOf(seed, [], { walls: [wall], districts: [{ id: "d", name: "The Dyers", ring }] });
      const plain = townOf(recipeOf(seed));
      const drawn = townOf(recipe);
      expect(drawn.walls.some((w) => w.drawnId === "w")).toBe(true);
      const far = farFrom(recipe);
      const changes = [2600, 7200, 20000].flatMap((population) =>
        farChanges(plain, drawn, far, bornForPopulation(population)).map((line) => `at ${population}: ${line}`),
      );
      expect(changes).toEqual([]);
      // Nor does either re-ward a lot beyond their reach: the lots outside the ring keep the ward they had (a suburb at a gate the wall moved excepted).
      const was = new Map(plain.lots.map((l) => [l.id, l.ward]));
      // A suburb is seeded outside a gate and named for where it is, so a gate the wall moves renames the suburb at it.
      const suburbs = new Set(plain.wards.filter((w) => w.kind === "suburb").map((w) => w.id));
      const inRing = (p: Point) => p[0] > cx - 60 && p[0] < cx + 90 && p[1] > cy - 60 && p[1] < cy + 80;
      for (const lot of drawn.lots) {
        const mid: Point = [lot.ring.reduce((s, p) => s + p[0], 0) / lot.ring.length, lot.ring.reduce((s, p) => s + p[1], 0) / lot.ring.length];
        if (!inRing(mid) && far(mid) && !suburbs.has(was.get(lot.id) ?? "")) expect(lot.ward).toBe(was.get(lot.id));
      }
    },
  );
});
