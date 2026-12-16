import { describe, expect, it } from "vitest";
import { makeGround, townTerrain } from "@/mapwright/lib/town/ground";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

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

/** A straight brushed river flowing east along y = 0. */
const eastward = stroke("river", [[-1500, 0], [1500, 0]], 20);

describe("makeGround rivers", () => {
  it("proposes a river of its own, about 30 m wide where it crosses the middle", () => {
    const course = makeGround(recipe()).mainCourse;
    expect(course?.strokeId).toBe("proposed-river");
    const middle = course!.points.reduce((best, [x], i) => (Math.abs(x) < Math.abs(course!.points[best][0]) ? i : best), 0);
    // The kernel's taper left uncompensated gives a half-width near 12.
    expect(course!.halfWidth[middle]).toBeGreaterThan(14);
    expect(course!.halfWidth[middle]).toBeLessThan(16);
  });

  it("drops its own river when the DM brushed one", () => {
    const water = makeGround(recipe({ strokes: [eastward] })).water.filter((body) => body.kind === "river");
    expect(water.map((body) => body.source)).toEqual(["brush"]);
  });

  it("has no river when the site says there is none", () => {
    const ground = makeGround(recipe({ site: { rivers: [] } }));
    expect(ground.mainCourse).toBeNull();
    expect(ground.water.filter((body) => body.kind === "river")).toEqual([]);
    expect(ground.side(0, -500)).toBe(1);
  });

  it("runs a site's river from where it enters to where it leaves", () => {
    const rivers = [{ enter: [-1420, 300] as Point, leave: [1420, -200] as Point, width: 40 }];
    const ground = makeGround(recipe({ site: { rivers } }));
    const points = ground.mainCourse!.points;
    expect(points[0]).toEqual([-1420, 300]);
    expect(points[points.length - 1]).toEqual([1420, -200]);
    // 40 m wide where it crosses the middle; the kernel's taper left in gives a half-width near 16.
    const middle = points.reduce((best, [x], i) => (Math.abs(x) < Math.abs(points[best][0]) ? i : best), 0);
    expect(Math.abs(ground.mainCourse!.halfWidth[middle] - 20)).toBeLessThan(1);
    expect(ground.water.filter((body) => body.kind === "river").map((body) => body.source)).toEqual(["site"]);
  });

  it("tells the two banks apart, right of the flow being 1", () => {
    const ground = makeGround(recipe({ strokes: [eastward] }));
    expect(ground.side(0, 200)).toBe(1);
    expect(ground.side(0, -200)).toBe(-1);
  });

  it("takes the wider of two rivers as the main one", () => {
    // The narrow one runs through the middle, so nearness alone would pick it.
    const narrow: Stroke<"river"> = { id: "narrow", kind: "river", paths: [[[-1500, 0], [1500, 0]]], radius: 6 };
    const wide = stroke("river", [[-1500, 300], [1500, 300]], 20);
    const ground = makeGround(recipe({ strokes: [narrow, wide] }));
    expect(ground.mainCourse?.strokeId).toBe("dm-river");
  });
});

describe("makeGround water and footing", () => {
  it("measures to the river's edge: wet on the line, the distance less the half-width on land", () => {
    const ground = makeGround(recipe({ strokes: [eastward] }));
    expect(ground.waterGap(0, 0)).toBeLessThanOrEqual(0);
    // 300 m off a mouth radius of 20, which the taper has not yet reached mid-river.
    expect(ground.waterGap(0, 300)).toBeGreaterThan(280);
    expect(ground.waterGap(0, 300)).toBeLessThan(290);
  });

  it("measures to brushed water that is no river, on every side of it", () => {
    const pool = stroke("water", [[300, 300]], 60);
    const ground = makeGround(recipe({ strokes: [pool], site: { rivers: [] } }));
    expect(ground.waterGap(300, 300)).toBeLessThanOrEqual(0);
    // 200 m from the middle of a 60 m pool, give or take two 8 m nodes.
    for (const [x, y] of [[300, 500], [300, 100], [500, 300], [100, 300]]) {
      expect(Math.abs(ground.waterGap(x, y) - 140)).toBeLessThan(16);
    }
    expect(ground.water.map((body) => [body.kind, body.source])).toEqual([["lake", "brush"]]);
  });

  it("drops the noise's puddles from the water, the gap and the heights", () => {
    const given = recipe({ seed: 16, site: { rivers: [] } });
    const rect = { x0: -1420, y0: -1420, x1: 1420, y1: 1420 };
    const raw = townTerrain(given).terrain.window({ rect, lod: 3 });
    const at = raw.channels.height!.findIndex((h) => h < 0);
    expect(at).toBeGreaterThanOrEqual(0);
    const x = (raw.ix0 + (at % raw.cols)) * raw.step;
    const y = (raw.iy0 + Math.floor(at / raw.cols)) * raw.step;
    const ground = makeGround(given);
    expect(ground.water).toEqual([]);
    expect(ground.waterGap(x, y)).toBe(Infinity);
    expect(ground.height(x, y)).toBe(0);
  });

  it("is infinitely far from water on a sheet with none", () => {
    const dry = stroke("high", [[0, 0]], 4000);
    const ground = makeGround(recipe({ strokes: [dry], site: { rivers: [] } }));
    expect(ground.waterGap(0, 0)).toBe(Infinity);
  });

  it("raises dry footing under a keep standing in water, but not under docks", () => {
    const rivers = [{ enter: [300, -1420] as Point, leave: [300, 1420] as Point, width: 120 }];
    const course = makeGround(recipe({ site: { rivers } })).mainCourse!;
    const [x, y] = course.points[Math.floor(course.points.length / 2)];
    const under = (kind: "keep" | "docks") =>
      makeGround(recipe({ pins: [{ id: "p", kind, x, y }], site: { rivers } })).height(x, y);
    expect(under("keep")).toBeGreaterThan(0);
    expect(under("docks")).toBeLessThan(0);
  });
});

describe("makeGround coast", () => {
  it("sinks the left of the direction of travel and names that shore the sea", () => {
    const coast = { points: [[-1500, 500], [1500, 500]] as Point[] };
    const ground = makeGround(recipe({ site: { rivers: [], coast } }));
    // Heading east, left is north.
    expect(ground.height(0, 300)).toBeLessThan(0);
    expect(ground.height(0, 700)).toBeGreaterThan(0);
    expect(ground.water.some((body) => body.kind === "sea" && body.source === "site")).toBe(true);
  });

  it("keeps the outside of a sharp bend dry", () => {
    const coast = { points: [[-500, 0], [0, 0], [-500, -300]] as Point[] };
    const ground = makeGround(recipe({ site: { rivers: [], coast } }));
    // East of the hairpin: left of the first leg taken alone, but outside the turn.
    expect(ground.height(104, -24)).toBeGreaterThan(0);
    expect(ground.height(-400, -80)).toBeLessThan(0);
  });
});

describe("makeGround sampling", () => {
  const given = recipe({ strokes: [stroke("forest", [[200, -400]], 80)] });
  const ground = makeGround(given);

  it("agrees with the terrain on a node, in both the reader and the 16 m grid", () => {
    const { terrain } = townTerrain(given);
    expect(ground.height(248, -600)).toBeCloseTo(terrain.height(248, -600, 3), 4);
    const { x0, y0, step, cols, values } = ground.heightGrid;
    expect(step).toBe(16);
    const c = 100;
    const r = 40;
    expect(values[r * cols + c]).toBeCloseTo(terrain.height(x0 + c * step, y0 + r * step, 3), 1);
  });

  it("knows a brushed wood from the ground round it", () => {
    expect(ground.brushedForest(200, -330)).toBe(true);
    expect(ground.brushedForest(200, -300)).toBe(false);
    expect(ground.cover(200, -400)).toBeCloseTo(1, 5);
  });

  it("hands the model numbers that survive JSON", () => {
    const model = { water: ground.water, height: ground.heightGrid, cover: ground.coverGrid };
    expect(JSON.parse(JSON.stringify(model))).toStrictEqual(model);
  });
});
