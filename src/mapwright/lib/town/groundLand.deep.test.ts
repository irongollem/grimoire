/*
 * The land a recipe asks for under a town (#1456): hills, mountains, meres and a sea.
 */

import { describe, expect, it, vi } from "vitest";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { makeGround } from "@/mapwright/lib/town/ground";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

function recipe(over: Partial<TownRecipe> = {}): TownRecipe {
  return {
    seed: 7,
    strokes: [],
    pins: [],
    population: 1000,
    order: null,
    sprawl: 0.5,
    fortification: 0.5,
    greenery: 0.5,
    locks: [],
    ...over,
  };
}

function stroke(kind: TownStrokeKind, path: Point[], radius: number): Stroke<typeof kind> {
  return { id: `dm-${kind}`, kind, paths: [path], radius };
}

describe("makeGround land", () => {
  const heights = (given: TownRecipe) => makeGround(given).heightGrid.values;
  const spreadOf = (values: number[]) => {
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length);
  };

  it("leaves the model as it was for a recipe with no land, or an empty or lowland one", () => {
    // Bug: a default of the land switched on for every stored town, redrawing it.
    const plain = townOnGround(recipe(), makeGround(recipe()));
    for (const land of [{}, { form: "lowland" as const, wet: 0 }]) {
      expect(townOnGround(recipe({ land }), makeGround(recipe({ land })))).toStrictEqual(plain);
    }
  }, 60_000);

  it("finds crags in mountains, with a face no house takes, and none in lowland", () => {
    const mountains = makeGround(recipe({ land: { form: "mountains" } }));
    expect(mountains.crags.length).toBeGreaterThan(0);
    // Just to the right of travel from a crest's middle is its face.
    const { points } = mountains.crags[0];
    const i = Math.floor(points.length / 2);
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const run = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    expect(mountains.cliff((ax + bx) / 2 - ((by - ay) / run) * 6, (ay + by) / 2 + ((bx - ax) / run) * 6)).toBe(true);
    expect(makeGround(recipe()).crags).toEqual([]);
  });

  it("rolls the ground for hills, and more for mountains, which also rise from the river's valley", () => {
    const flat = spreadOf(heights(recipe()));
    const hills = spreadOf(heights(recipe({ land: { form: "hills" } })));
    expect(hills).toBeGreaterThan(2 * flat);
    const mountains = makeGround(recipe({ land: { form: "mountains" }, site: { rivers: [] } }));
    // 2200 m off the axis is 220 m up on the noise, which at its most moves 140 either way of its bias of 60.
    const mean = (y: number) =>
      [-1600, -800, 0, 800, 1600].reduce((sum, x) => sum + mountains.height(x, y), 0) / 5;
    expect(mean(2400) - mean(0)).toBeGreaterThan(150);
    expect(mean(-2400) - mean(0)).toBeGreaterThan(150);
  });

  it("does not move the mountains under a brushed river", () => {
    // Bug: the valley following a brush stroke, so one mark reshapes the whole sheet.
    const land = { form: "mountains" as const };
    const brushed = makeGround(recipe({ land, strokes: [stroke("river", [[-1500, -200], [1500, 900]], 20)] }));
    const plain = makeGround(recipe({ land }));
    expect(brushed.height(-1800, -1900)).toBe(plain.height(-1800, -1900));
  });

  it("keeps houses off the mountain sides", () => {
    // Bug: the town building up the slopes as it would on flat ground, where over a third of houses pass 0.35.
    // The settlement's limit is 0.22 on a 20 m grid, so a house between nodes can stand a little over it.
    const given = recipe({ population: 3000, land: { form: "mountains" } });
    const ground = makeGround(given);
    const buildings = townOnGround(given, ground).buildings;
    expect(buildings.length).toBeGreaterThan(100);
    const steep = buildings.filter(({ parts }) => {
      const [a, , c] = parts[0].ring;
      const x = (a[0] + c[0]) / 2;
      const y = (a[1] + c[1]) / 2;
      const dx = (ground.height(x + 20, y) - ground.height(x - 20, y)) / 40;
      const dy = (ground.height(x, y + 20) - ground.height(x, y - 20)) / 40;
      return Math.sqrt(dx * dx + dy * dy) > 0.35;
    });
    expect(steep.length).toBe(0);
  }, 60_000);

  it("still holds a town of some 18,000 souls among mountains", () => {
    // Bug: relief and the slope limit leaving so little ground that a mountain town stops at 5,000.
    const given = recipe({ population: 50000, land: { form: "mountains" } });
    expect(townOnGround(given, makeGround(given)).capacity).toBeGreaterThan(18000);
  }, 60_000);

});
