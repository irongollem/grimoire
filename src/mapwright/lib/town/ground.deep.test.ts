import { describe, expect, it, vi } from "vitest";
import { townOnGround } from "@/mapwright/lib/town/generate";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { makeGround, townTerrain } from "@/mapwright/lib/town/ground";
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

  it("adds a brushed brook far out to the land and moves nothing of the town's river", () => {
    // Bug: any river stroke dropping the seed's river, so the town moves to the brook.
    const brook: Stroke<"river"> = { id: "brook", kind: "river", paths: [[[-1400, -1100], [1400, -1150]]], radius: 3 };
    const before = makeGround(recipe());
    const after = makeGround(recipe({ strokes: [brook] }));
    expect(after.mainCourse).toEqual(before.mainCourse);
    expect(after.water.filter((body) => body.kind === "river").map((body) => body.source)).toEqual(["seed", "brush"]);
    expect(after.waterGap(0, -1123)).toBeLessThanOrEqual(0);
    for (const [x, y] of [[0, 0], [200, -300], [-600, 500], [900, 900]]) {
      expect(after.height(x, y)).toBe(before.height(x, y));
    }
    expect(townOnGround(recipe({ strokes: [brook] }), after).centre).toEqual(townOnGround(recipe(), before).centre);
  }, 40_000);

  it.each([
    ["a wide river far from the town", [[-1400, -900], [1400, -900]] as Point[], 40],
    ["a narrow one through the town", [[-1400, 0], [1400, 0]] as Point[], 8],
    ["a short wide stub in the town", [[-100, 0], [100, 0]] as Point[], 20],
  ])("keeps its own river as the main one beside %s", (_, path, radius) => {
    // Bug: one of the three tests for a main river dropped.
    const ground = makeGround(recipe({ strokes: [stroke("river", path, radius)] }));
    expect(ground.mainCourse?.strokeId).toBe("proposed-river");
  });

  it("does not take a brook for the main river where the land has none", () => {
    // Bug: the only river on the sheet taken as main, so the town goes to sit on a brook.
    const brook = stroke("river", [[-1400, -900], [1400, -900]], 3);
    expect(makeGround(recipe({ strokes: [brook], site: { rivers: [] } })).mainCourse).toBeNull();
  });

  it("has no river when the site says there is none", () => {
    const ground = makeGround(recipe({ site: { rivers: [] } }));
    expect(ground.mainCourse).toBeNull();
    expect(ground.water.filter((body) => body.kind === "river")).toEqual([]);
    expect(ground.side(0, -500)).toBe(1);
  });

  it("runs a site's river from where it enters to where it leaves", () => {
    const rivers = [{ enter: [-TOWN_HALF, 300] as Point, leave: [TOWN_HALF, -200] as Point, width: 40 }];
    const ground = makeGround(recipe({ site: { rivers } }));
    const points = ground.mainCourse!.points;
    expect(points[0]).toEqual([-TOWN_HALF, 300]);
    expect(points[points.length - 1]).toEqual([TOWN_HALF, -200]);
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

  it("keeps the far bank the far bank beyond a hill that dams the river in two", () => {
    // Bug: `side` read only the piece of the main river nearest the middle, so on seed 13 a hill on the river cut it
    // in two and the near piece's end, extended as a line, put every field and wood a kilometre east on the other
    // bank (#1456).
    const hill = stroke("high", [[297, -144], [277, -164]], 80);
    const plain = makeGround(recipe({ seed: 13 }));
    const painted = makeGround(recipe({ seed: 13, strokes: [hill] }));
    // The river really is cut: the main piece is shorter than the whole river.
    expect(painted.mainCourse!.points.length).toBeLessThan(plain.mainCourse!.points.length);
    const flipped: string[] = [];
    for (let x = -3000; x <= 3000; x += 250) {
      for (let y = -3000; y <= 3000; y += 250) {
        const far = Math.abs(x - 297) > 600 || Math.abs(y + 144) > 600;
        if (far && plain.side(x, y) !== painted.side(x, y)) flipped.push(`${x},${y}`);
      }
    }
    expect(flipped).toEqual([]);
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
    const rect = { x0: -TOWN_HALF, y0: -TOWN_HALF, x1: TOWN_HALF, y1: TOWN_HALF };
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
    const rivers = [{ enter: [300, -TOWN_HALF] as Point, leave: [300, TOWN_HALF] as Point, width: 120 }];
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

describe("makeGround water areas", () => {
  const coast = { points: [[-1500, 500], [1500, 500]] as Point[] };
  const pool = stroke("water", [[-600, -600]], 70);
  const pond = { ...stroke("water", [[700, -700]], 30), id: "dm-pond" };
  const cases = [
    ["the seed's river", recipe(), "river"],
    ["a brushed lake and pond", recipe({ strokes: [pool, pond], site: { rivers: [] } }), "lake"],
    ["a lake against the river", recipe({ strokes: [stroke("water", [[0, -100]], 90), eastward] }), "lake"],
    ["a site's sea", recipe({ site: { rivers: [], coast } }), "sea"],
  ] as const;

  it.each(cases)("fills what is water and only that: %s", (_, given, kind) => {
    // Bug: rings left open, trimmed where a river runs, past the sheet, or filling dry ground.
    const ground = makeGround(given);
    const bodies = ground.water.filter((body) => body.kind === kind);
    expect(bodies.length).toBeGreaterThan(0);
    for (const ring of ground.water.flatMap((body) => body.area)) {
      expect(ring[ring.length - 1]).toEqual(ring[0]);
      expect(Math.max(...ring.flat().map(Math.abs))).toBeLessThanOrEqual(TOWN_HALF);
    }
    let wet = 0;
    let dry = 0;
    for (let x = -TOWN_HALF + 5; x < TOWN_HALF; x += 37) {
      for (let y = -TOWN_HALF + 5; y < TOWN_HALF; y += 37) {
        const inside = ground.water.some(
          (body) => body.area.filter((ring) => pointInRing(ring, x, y)).length % 2 === 1,
        );
        const gap = ground.waterGap(x, y);
        // Within a node or two of the edge the two ways of measuring may differ.
        // Still water reads exactly 0 between wet nodes, a river less than 0.
        if (gap === 0 || gap <= -2) {
          expect(inside, `${x},${y} is ${gap}`).toBe(true);
          wet++;
        } else if (gap > 16) {
          expect(inside, `${x},${y} is ${gap}`).toBe(false);
          dry++;
        }
        if (inside) expect(gap, `${x},${y}`).toBeLessThan(10);
      }
    }
    expect(wet).toBeGreaterThan(0);
    expect(dry).toBeGreaterThan(0);
  });

  it("keeps a lake whole where the river cuts into it", () => {
    const lake = stroke("water", [[0, -100]], 90);
    const ground = makeGround(recipe({ strokes: [lake, eastward] }));
    const body = ground.water.find((w) => w.kind === "lake");
    // 30 m from the river's edge the shore is trimmed to 8 m, but the fill reaches the river.
    for (const y of [-80, -40, -24]) {
      expect(body!.area.filter((ring) => pointInRing(ring, 0, y)).length % 2, `${y}`).toBe(1);
    }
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
