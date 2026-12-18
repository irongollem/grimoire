import { describe, expect, it } from "vitest";
import { terrainCost, type CostSpec } from "@/mapwright/lib/cost";
import { findPath } from "@/mapwright/lib/path";
import { compileTerrain, type Terrain } from "@/mapwright/lib/terrain";

const DRY = { cover: 0, clear: 0, arid: 0, frozen: 0 };

function fake(height: (x: number, y: number) => number, at?: (x: number, y: number) => Partial<typeof DRY>): Terrain {
  return {
    height,
    at: (x, y) => ({ ...DRY, ...at?.(x, y), height: height(x, y) }),
    window: () => {
      throw new Error("unused");
    },
    residual: () => 0,
    courses: [],
    waterLines: [],
    cliffs: [],
  };
}

/** Rising one metre per metre eastward, under water west of x = 0, wooded south of y = 0. */
const plane = fake(
  (x) => x,
  (_x, y) => ({ cover: y > 0 ? 1 : 0 }),
);
const flat = fake(() => 10);

const NONE: CostSpec = { slope: 0, water: 0, cover: 0 };
const cost = (spec: Partial<CostSpec>, terrain = plane) => terrainCost(terrain, { ...NONE, ...spec }, 1);

describe("terrainCost", () => {
  it("charges slope both ways and uphill only for climbing", () => {
    // Bug: uphill applied to descents, so a river cannot run down.
    expect(cost({ slope: 2 })(1, 0, 2, 0)).toBe(3);
    expect(cost({ slope: 2 })(2, 0, 1, 0)).toBe(3);
    expect(cost({ uphill: 5 })(1, 0, 2, 0)).toBe(6);
    expect(cost({ uphill: 5 })(2, 0, 1, 0)).toBe(1);
  });

  it("spreads a diagonal's climb over its longer run", () => {
    // Bug: a diagonal graded as a straight step, so roads shun diagonals on slopes.
    expect(cost({ slope: 1 })(1, 0, 2, 1)).toBeCloseTo(1 + 1 / Math.SQRT2, 12);
  });

  it("blocks or prices a step into water, by the spec", () => {
    // Bug: null read as free water, or no way out of water once in it.
    expect(cost({ water: null })(0, 0, -1, 0)).toBe(Infinity);
    expect(cost({ water: 7 })(0, 0, -1, 0)).toBe(8);
    expect(cost({ water: null })(-1, 0, 0, 0)).toBe(1);
  });

  it.each([
    ["cover", { cover: 1 }],
    ["arid", { arid: 1 }],
    ["frozen", { frozen: 1 }],
    ["clear", { clear: 1 }],
  ])("charges %s where the step ends", (name, ground) => {
    // Bug: a weight that never reaches the field, or a ground kind never sampled when cover is 0.
    const terrain = fake(
      () => 10,
      (_x, y) => (y > 0 ? ground : {}),
    );
    expect(cost({ [name]: 3 }, terrain)(1, 0, 1, 1)).toBe(4);
    expect(cost({ [name]: 3 }, terrain)(1, 1, 1, 0)).toBe(1);
  });

  it("keeps far-apart nodes apart", () => {
    // Bug: a cache key too narrow, so one node answers with another's height.
    const field = cost({ slope: 1 }, fake((x, y) => 10 + x + 1000 * y));
    field(0, 1, 1, 1);
    // Only one end of this step would collide, so the difference in height would show it.
    expect(field(4096, 0, 4096, 1)).toBe(1001);
  });

  it.each([32, 64, 128])("sees a narrow river between the nodes of a %i m step", (step) => {
    // Bug: only the ends sampled, so a 29 m river is free to cross, straight or on the slant.
    const lod = Math.log2(step);
    for (const [from, to] of [
      [-500, 500],
      [-300, 700],
    ]) {
      const terrain = compileTerrain({
        seed: 4,
        profile: { top: 9, bottom: 3, relief: 0, gain: 0.5, bias: 10, waterDepth: 6, rise: 0, greenery: 0 },
        strokes: [{ id: "r", kind: "river", paths: [[[from + 13, -3000], [to + 13, 3000]]], radius: 15 }],
        pins: [],
      });
      const result = findPath({
        from: [-1024, 0],
        to: [1024, 0],
        lod,
        within: { x0: -1024, y0: -2048, x1: 1024, y1: 2048 },
        cost: terrainCost(terrain, { slope: 0, water: null, cover: 0 }, lod),
      });
      expect(result.found).toBe(false);
    }
  });

  it("sees narrow water that is not a line, under the middle of a step", () => {
    // Bug: a brushed pond or an inlet of noise, narrower than the step, walked over.
    const ditch = fake((x) => (x === 1 ? -1 : 10));
    expect(cost({ water: null }, ditch)(0, 0, 1, 0)).toBe(Infinity);
  });

  it("follows a built road over shorter open ground", () => {
    // Bug: a factor below 1 clamped away, so a built road attracts nothing.
    const road: CostSpec = { ...NONE, overlays: [{ kind: "along", points: [[0, 0], [0, 8], [40, 8], [40, 0]], radius: 0.5, factor: 0.3 }] };
    const route = (spec: CostSpec) =>
      findPath({ from: [0, 0], to: [40, 0], lod: 1, within: { x0: -10, y0: -20, x1: 50, y1: 20 }, cost: terrainCost(flat, spec, 1) });
    expect(route(NONE).points.every(([, y]) => y === 0)).toBe(true);
    expect(route(road).points).toContainEqual([20, 8]);
    expect(terrainCost(flat, road, 1)(0, 0, 0, 1)).toBeCloseTo(1, 12);
    expect(terrainCost(flat, road, 1)(10, 0, 11, 0)).toBeCloseTo(1 / 0.3, 12);
  });

  it("is stopped by a wall and gets through its gate", () => {
    // Bug: a diagonal slipping through a wall between two nodes, or touching it end-on.
    const wall = (points: [number, number][]): CostSpec => ({ ...NONE, overlays: [{ kind: "across", points, factor: null }] });
    const route = (spec: CostSpec) =>
      findPath({ from: [-8, 0], to: [8, 0], lod: 1, within: { x0: -16, y0: -16, x1: 16, y1: 16 }, cost: terrainCost(flat, spec, 1) });
    expect(route(wall([[-1, -16], [3, 16]])).found).toBe(false);
    expect(route(wall([[0, -16], [0, 16]])).found).toBe(false);
    expect(route(wall([[0, -16], [0, 6]])).found).toBe(true);
  });

  it("refuses a road factor that would divide by nothing", () => {
    // Bug: factor 0 making every other step infinite or NaN.
    expect(() => cost({ overlays: [{ kind: "along", points: [], radius: 1, factor: 0 }] })).toThrow(/above 0/);
  });
});

describe("terrainCost across a cliff", () => {
  const withCliff: Terrain = { ...flat, cliffs: [{ strokeId: "c", points: [[0.5, -10], [0.5, 10]] }] };

  it("blocks a step over the crest when the spec says null, and prices it otherwise", () => {
    // Bug: null read as free, or a cliff that only counts when the step ends on it.
    expect(cost({ cliff: null }, withCliff)(0, 0, 1, 0)).toBe(Infinity);
    expect(cost({ cliff: 6 }, withCliff)(0, 0, 1, 0)).toBe(7);
    expect(cost({ cliff: null }, withCliff)(1, 0, 2, 0)).toBe(1);
  });

  it("ignores a cliff when the spec leaves it out", () => {
    // Bug: a road that shuns cliffs it was never asked to.
    expect(cost({}, withCliff)(0, 0, 1, 0)).toBe(1);
  });
});

