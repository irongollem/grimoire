/*
 * A road or a bridge the DM drew moves nothing beyond its reach, at every population (#1456, baseline.ts). The town
 * is grown twice, as if nothing had been drawn and as it was drawn, and the drawn run is kept only within the
 * reach of the lines (baseline.ts: DRAWN_REACH and the seam round them). Beyond it the plain town stands, up to the city of
 * 50,000: buildings, lots, roads, landmarks, squares, walls, fields and woods.
 *
 * Bug: a drawn lane re-routed a street, shifted the outer wall and re-ranked the growth a kilometre away.
 */

import { describe, expect, it, vi } from "vitest";
import { drawnLines } from "@/mapwright/lib/town/baseline";
import { at, channel, recipeOf, townOf } from "@/mapwright/lib/town/drawnTestKit";
import { farChanges } from "@/mapwright/lib/town/localityKit";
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

vi.setConfig({ testTimeout: 60_000 });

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
