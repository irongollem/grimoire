import { describe, expect, it } from "vitest";
import { compileTerrain, type TerrainProfile, type TerrainSpec } from "@/mapwright/lib/terrain";
import type { Stroke } from "@/mapwright/public/types";

const PROFILE: TerrainProfile = {
  top: 9,
  bottom: 2,
  relief: 40,
  gain: 0.5,
  bias: 5,
  waterDepth: 8,
  rise: 30,
  greenery: 0.5,
};

const spec = (over: Partial<TerrainSpec> = {}, profile: Partial<TerrainProfile> = {}): TerrainSpec => ({
  seed: 11,
  profile: { ...PROFILE, ...profile },
  strokes: [],
  pins: [],
  ...over,
});

const stroke = (kind: Stroke["kind"], points: Stroke["paths"][number], radius = 60): Stroke => ({
  id: `${kind}-1`,
  kind,
  paths: [points],
  radius,
});

/** Off the lattice, spread over a town sheet. */
const PLACES = Array.from({ length: 200 }, (_, i): [number, number] => [(i * 97.3) % 900, -(i * 61.7) % 700]);

const BRUSHED = [
  stroke("water", [
    [0, 0],
    [200, 0],
  ]),
  stroke("river", [
    [-300, -200],
    [0, 100],
    [300, 150],
  ], 20),
  stroke("high", [[100, 150]]),
  stroke("range", [[-100, -150]]),
];

describe("compileTerrain", () => {
  it("lets the brush outvote the noise, whatever the seed", () => {
    // Bug: the noise added after the strokes, so a brushed lake comes up dry on a high seed.
    for (let seed = 0; seed < 20; seed++) {
      const wet = compileTerrain(spec({ seed, strokes: [stroke("water", [[0, 0]])] }, { bias: 60 }));
      const dry = compileTerrain(spec({ seed, strokes: [stroke("land", [[0, 0]])] }, { bias: -60 }));
      expect(wet.height(10, 10, 2)).toBeLessThan(0);
      expect(dry.height(10, 10, 2)).toBeGreaterThan(0);
    }
  });

  it("keeps a pin dry, unless the brush drowns it", () => {
    // Bug: the precedence brush > pins > seed inverted either way.
    const drowned = spec({}, { bias: -60 });
    const pins = [{ x: 0, y: 0, radius: 50 }];
    expect(compileTerrain(drowned).height(0, 0, 2)).toBeLessThan(0);
    expect(compileTerrain({ ...drowned, pins }).height(0, 0, 2)).toBeGreaterThan(0);
    expect(compileTerrain({ ...drowned, pins }).height(80, 0, 2)).toBe(compileTerrain(drowned).height(80, 0, 2));
    const brushed = compileTerrain({ ...drowned, pins, strokes: [stroke("water", [[0, 0]])] });
    expect(brushed.height(0, 0, 2)).toBeLessThan(0);
  });

  it("ignores a pin with no ground to claim", () => {
    // Bug: 0 / 0 at the pin itself, or a negative radius lifting the whole sheet.
    const drowned = spec({}, { bias: -60 });
    const pins = [
      { x: 0, y: 0, radius: 0 },
      { x: 0, y: 0, radius: -5 },
    ];
    for (const x of [0, 300]) {
      expect(compileTerrain({ ...drowned, pins }).height(x, 0, 2)).toBe(compileTerrain(drowned).height(x, 0, 2));
    }
  });

  it("changes nothing away from a new mark", () => {
    // Bug: one input reshuffling the rest of the map.
    const before = compileTerrain(spec());
    const after = compileTerrain(spec({ strokes: [stroke("water", [[5000, 5000]])], pins: [{ x: -5000, y: 0, radius: 90 }] }));
    for (const [x, y] of PLACES) expect(after.at(x, y, 2)).toEqual(before.at(x, y, 2));
  });

  it("never moves a coarse node when a window is refined", () => {
    // Bug: window-relative sampling, or anything about the ground tied to the sample step.
    const terrain = compileTerrain(spec({ strokes: BRUSHED, pins: [{ x: 250, y: -100, radius: 80 }] }));
    const channels = ["height", "cover"] as const;
    const rect = { x0: -256, y0: -256, x1: 256, y1: 256 };
    const coarse = terrain.window({ rect, lod: 5, channels });
    const fine = terrain.window({ rect, lod: 3, channels });
    for (let r = 0; r < coarse.rows; r++) {
      for (let c = 0; c < coarse.cols; c++) {
        for (const name of channels) {
          expect(fine.channels[name]?.[r * 4 * fine.cols + c * 4]).toBe(coarse.channels[name]?.[r * coarse.cols + c]);
        }
      }
    }
  });

  it("gives two overlapping windows the same ground", () => {
    // Bug: a column or row offset counted from the window's own corner. Unbrushed, since the flat bed of a lake
    // would read the same wherever it was sampled.
    const terrain = compileTerrain(spec());
    const a = terrain.window({ rect: { x0: -64, y0: -64, x1: 64, y1: 64 }, lod: 3 });
    const b = terrain.window({ rect: { x0: -3, y0: 5, x1: 200, y1: 90 }, lod: 3 });
    // b starts at node (-1, 0); a at node (-8, -8). Node (2, 3) is in both.
    const at = (w: typeof a, ix: number, iy: number) => w.channels.height?.[(iy - w.iy0) * w.cols + (ix - w.ix0)];
    expect(at(b, 2, 3)).toBe(at(a, 2, 3));
    expect(at(a, 2, 3)).toBe(Math.fround(terrain.height(16, 24, 3)));
    expect([b.ix0, b.iy0, b.cols, b.rows]).toEqual([-1, 0, 27, 13]);
  });

  it("stays within its own stated error at a coarse lod, strokes included", () => {
    // Bug: a stroke that amplifies the noise, or a residual that leaves the relief out.
    const terrain = compileTerrain(spec({ strokes: BRUSHED }));
    let moved = 0;
    for (const [x, y] of PLACES) {
      const gap = Math.abs(terrain.height(x, y, 6) - terrain.height(x, y, 1));
      expect(gap).toBeLessThanOrEqual(terrain.residual(6));
      moved = Math.max(moved, gap);
    }
    expect(moved).toBeGreaterThan(0.5);
  });

  it("grows more forest as greenery rises, and none under water", () => {
    // Bug: the greenery slider ignored or reversed; trees standing in a lake.
    const wooded = (greenery: number) =>
      PLACES.reduce((sum, [x, y]) => sum + compileTerrain(spec({}, { greenery, bias: 100 })).at(x, y, 2).cover, 0);
    expect(wooded(0.8)).toBeGreaterThan(wooded(0.2) + 20);
    const lake = compileTerrain(
      spec({ strokes: [stroke("water", [[0, 0]]), stroke("forest", [[0, 0]])] }),
    );
    expect(lake.at(0, 0, 2).cover).toBe(0);
  });

  it("refuses a window too large to hold", () => {
    // Bug: a fine lod over a whole land allocating until the worker dies.
    expect(() => compileTerrain(spec()).window({ rect: { x0: 0, y0: 0, x1: 100_000, y1: 100_000 }, lod: 2 })).toThrow(
      /too large/,
    );
  });

  it("ranks a generator's proposal below the pins and the brush", () => {
    // Bug: the town's proposed river passed off as a brush stroke, flooding a pinned temple.
    const river = stroke("river", [[-200, 0], [200, 0]], 20);
    const pins = [{ x: 0, y: 0, radius: 60 }];
    const flooded = compileTerrain(spec({ proposed: [river] }, { bias: 60 }));
    const pinned = compileTerrain(spec({ proposed: [river], pins }, { bias: 60 }));
    expect(flooded.height(0, 0, 2)).toBeLessThan(0);
    expect(pinned.height(0, 0, 2)).toBeGreaterThan(0);
    // The river is not drawn through the temple either, and still is on both sides of it.
    expect(pinned.courses.length).toBe(2);
    expect(pinned.courses.flatMap((c) => c.points).some(([x]) => Math.abs(x) < 10)).toBe(false);
    expect(pinned.waterLines.length).toBe(2);
  });

  it("applies the proposal to the seed's ground, under the brush", () => {
    // Bug: a proposal added after the strokes, so a continent's outline drowns brushed land.
    const sink = compileTerrain(spec({ strokes: [stroke("land", [[0, 0]])] }), (point) => {
      point.height -= 500;
    });
    expect(sink.height(0, 0, 2)).toBeGreaterThan(0);
    expect(sink.height(900, 900, 2)).toBeLessThan(-400);
  });

  it("never lowers ground under a pin", () => {
    // Bug: a pin that flattens a hill down to its footing.
    const high = spec({}, { bias: 200 });
    const pinned = compileTerrain({ ...high, pins: [{ x: 0, y: 0, radius: 80 }] });
    for (const x of [0, 20, 50]) expect(pinned.height(x, 0, 2)).toBe(compileTerrain(high).height(x, 0, 2));
  });

  it.each([
    ["inside out", { x0: 100, y0: 0, x1: -100, y1: 10 }],
    ["not a number", { x0: Number.NaN, y0: 0, x1: 10, y1: 10 }],
  ])("refuses a rect that is %s", (_name, rect) => {
    // Bug: a negative size slipping under the node cap and coming back as zeros.
    expect(() => compileTerrain(spec()).window({ rect, lod: 2 })).toThrow(/inside out/);
  });
});

describe("a brushed river runs downhill", () => {
  const flat = { relief: 0, bias: 5 };
  const west = stroke("high", [[-300, 0]], 120);
  const river = (path: [number, number][]): Stroke => ({ id: "r", kind: "river", paths: [path], radius: 10 });
  const downhill: [number, number][] = [[300, 0], [100, 0], [-300, 0]].reverse() as [number, number][];
  const courseOf = (path: [number, number][]) => compileTerrain(spec({ strokes: [west, river(path)] }, flat)).courses;

  it("turns a river drawn uphill, so drawing it either way gives the same course", () => {
    // Bug: the DM's drawing order taken as the flow, so a river drawn from the sea runs up the valley.
    const uphill = [...downhill].reverse();
    expect(courseOf(uphill)).toEqual(courseOf(downhill));
    const [course] = courseOf(uphill);
    expect(course.points[0][0]).toBeCloseTo(-300, 6);
  });

  it("starts at the higher end and keeps every path's order when turned", () => {
    // Bug: points reversed but not the order of the extensions, leaving a river that doubles back.
    const split: Stroke = { id: "r", kind: "river", radius: 10, paths: [[[300, 0], [200, 0]], [[200, 0], [-300, 0]]] };
    const flipped = compileTerrain(spec({ strokes: [west, split] }, flat)).courses;
    const whole = courseOf([[300, 0], [200, 0], [-300, 0]]);
    expect(flipped).toEqual(whole);
  });

  it("keeps the drawn direction on level ground", () => {
    // Bug: a tie broken at random, so the same recipe flows two ways on two machines.
    for (const path of [[[-300, 0], [300, 0]], [[300, 0], [-300, 0]]] as [number, number][][]) {
      const [course] = compileTerrain(spec({ strokes: [river(path)] }, flat)).courses;
      expect(course.points[0][0]).toBeCloseTo(path[0][0], 6);
    }
  });

  it("leaves a recipe with no river exactly as before", () => {
    // Bug: the settled pass changing the ground of a map that has no brushed river.
    const strokes = [west, stroke("water", [[0, 100]]), stroke("high", [[100, 150]])];
    const a = compileTerrain(spec({ strokes }));
    expect(PLACES.map(([x, y]) => a.at(x, y, 2))).toEqual(PLACES.map(([x, y]) => compileTerrain(spec({ strokes })).at(x, y, 2)));
    expect(a.courses).toEqual([]);
  });

  it("hands on the cliffs it was drawn with", () => {
    // Bug: terrain.cliffs left empty, so ink and cost never see a cliff.
    const cliff: Stroke = { id: "c", kind: "cliff", radius: 30, paths: [[[-100, 0], [100, 0]]] };
    expect(compileTerrain(spec({ strokes: [cliff] })).cliffs.map((c) => c.strokeId)).toEqual(["c"]);
  });
});

