/*
 * Water made by the land itself: meres over wet ground, and the shore of a sea (#1456).
 */

import { describe, expect, it, vi } from "vitest";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { makeGround } from "@/mapwright/lib/town/ground";
import { TOWN_HALF } from "@/mapwright/lib/town/params";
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
  /** Every corner of every house and wing the town would build. */
  const corners = (given: TownRecipe) => {
    const ground = makeGround(given);
    const points = townOnGround(given, ground).buildings.flatMap((b) => b.parts.flatMap((part) => part.ring));
    return { ground, points };
  };

  it("lays meres over wet land, dry round the market, with every house clear of the water", () => {
    const given = recipe({ population: 3000, land: { wet: 1 } });
    const { ground, points } = corners(given);
    const meres = ground.water.filter((body) => body.kind === "lake");
    expect(meres.length).toBeGreaterThanOrEqual(3);
    expect(ground.water.some((body) => body.kind === "sea")).toBe(false);
    expect(points.length).toBeGreaterThan(0);
    for (const [x, y] of points) expect(ground.waterGap(x, y), `${x},${y}`).toBeGreaterThan(3.4);
  }, 60_000);

  it("keeps the noise the same within 350 m of a pinned market", () => {
    const pins = [{ id: "m", kind: "market" as const, x: 900, y: 900 }];
    const wet = makeGround(recipe({ pins, land: { wet: 1 } }));
    const dry = makeGround(recipe({ pins }));
    for (const [x, y] of [[900, 900], [1150, 900], [900, 650], [1100, 1100]]) {
      expect(wet.height(x, y), `${x},${y}`).toBe(dry.height(x, y));
    }
  });

  it("lets the brush raise land out of a mere", () => {
    const land = { wet: 1 };
    const before = makeGround(recipe({ land }));
    const at = before.water.find((body) => body.kind === "lake")!.area[0];
    const x = at.reduce((sum, p) => sum + p[0], 0) / at.length;
    const y = at.reduce((sum, p) => sum + p[1], 0) / at.length;
    const after = makeGround(recipe({ land, strokes: [stroke("high", [[x, y]], 400)] }));
    expect(after.height(x, y)).toBeGreaterThan(Math.max(0, before.height(x, y)));
  });

  it.each([
    ["east", 0, [1, 0]],
    ["south", Math.PI / 2, [0, 1]],
    ["west", Math.PI, [-1, 0]],
    ["north", -Math.PI / 2, [0, -1]],
  ] as const)("puts the sea to the %s when that is its bearing", (_, bearing, [ux, uy]) => {
    // Bug: the shore run the wrong way round, so the town's side floods and the far side stays dry.
    const ground = makeGround(recipe({ site: { rivers: [] }, land: { sea: { bearing } } }));
    expect(ground.height(ux * 1100, uy * 1100)).toBeLessThan(0);
    expect(ground.height(-ux * 1100, -uy * 1100)).toBeGreaterThan(0);
    const sea = ground.water.filter((body) => body.kind === "sea");
    expect(sea).toHaveLength(1);
    expect(sea[0].area.some((ring) => pointInRing(ring, ux * 1100, uy * 1100))).toBe(true);
  });

  it("sets the shore at the asked distance, 700 m by default and never nearer than 150", () => {
    const shoreAt = (distance?: number) => {
      const ground = makeGround(recipe({ site: { rivers: [] }, land: { sea: { bearing: 0, distance } } }));
      let x = 0;
      while (ground.height(x, 0) >= 0 && x < TOWN_HALF) x += 4;
      return x;
    };
    for (const [distance, expected] of [[undefined, 700], [1200, 1200], [0, 150]] as const) {
      expect(Math.abs(shoreAt(distance) - expected), `${distance}`).toBeLessThan(80);
    }
  });

  it("seeds the bearing of a sea that names none", () => {
    // Bug: a fixed default bearing, so every such town has its sea on the same side.
    const sides = [1, 2, 3, 4, 5, 6].map((seed) => {
      const ground = makeGround(recipe({ seed, site: { rivers: [] }, land: { sea: {} } }));
      expect(ground.water.some((body) => body.kind === "sea")).toBe(true);
      return Array.from({ length: 8 }, (_, i) => i).filter(
        (i) => ground.height(1100 * Math.cos((i * Math.PI) / 4), 1100 * Math.sin((i * Math.PI) / 4)) < 0,
      ).join();
    });
    expect(new Set(sides).size).toBeGreaterThan(2);
  }, 40_000);

  it("takes the site's coast over the recipe's sea", () => {
    const coast = { points: [[-1500, 500], [1500, 500]] as Point[] };
    const ground = makeGround(recipe({ site: { rivers: [], coast }, land: { sea: { bearing: 0, distance: 300 } } }));
    expect(ground.height(0, 300)).toBeLessThan(0);
    expect(ground.height(1100, 800)).toBeGreaterThan(0);
  });
});
