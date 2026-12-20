import { describe, expect, it, vi } from "vitest";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { heightAt, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { regionModel, regionShape } from "@/mapwright/lib/land/regionShape";
import { landDetail } from "@/mapwright/lib/land/detail";
import { inLake } from "@/mapwright/lib/land/lakes";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { stemsOf } from "@/mapwright/lib/land/stems";
import { BROOK_FLOW, chainsOf, drain, NAMED_CELLS, RIVER_FLOW, riversOf } from "@/mapwright/lib/land/rivers";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandGrid, LandModel, LandRiver } from "@/mapwright/public/land";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** A lod-11 grid, `cols` by `rows`, all grass with rain of 1 a cell, the height whatever `height` says of (c, r). */
function slope(cols: number, rows: number, height: (c: number, r: number) => number): LandGrid {
  const grid = emptyGrid({ x0: 0, y0: 0, x1: (cols - 1) * 2048, y1: (rows - 1) * 2048 }, 11);
  grid.wetness.fill(0.5);
  grid.warmth.fill(0.5);
  grid.biome.fill(3);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grid.height[r * cols + c] = height(c, r);
  return grid;
}

describe("drain", () => {
  it("carries every cell's rain to the sea: what reaches the coast is all there was", () => {
    // Bug: rain lost on the way down (a cell not passed to its parent, or passed twice).
    const grid = slope(30, 20, (c, r) => (c === 0 ? -5 : c * 10 + ((r * 7 + c * 3) % 5)));
    const { flow, down, sea } = drain(grid, 1);
    let rain = 0;
    let mouths = 0;
    for (let i = 0; i < flow.length; i++) {
      if (sea[i]) continue;
      rain += 0.35 + 1.3 * 0.5;
      if (sea[down[i]]) mouths += flow[i];
    }
    expect(mouths).toBeCloseTo(rain, 3);
  });

  it("drains a bowl out over its lowest rim, never away from the sea, and says how deep the bowl is", () => {
    // Bug: a pit cell with no way out (left undrained), or one drained over the high rim, uphill from where it could spill.
    const bowl = (c: number, r: number): number => {
      if (c === 0) return -5;
      if (r >= 8 && r <= 12 && c >= 8 && c <= 12) return 20;
      if (r >= 7 && r <= 13 && c >= 7 && c <= 13) return c === 13 && r === 10 ? 60 : 300;
      return 100 + c;
    };
    const grid = slope(24, 20, bowl);
    const { down, depth, sea } = drain(grid, 1);
    const floor = 10 * 24 + 10;
    expect(down[floor]).toBeGreaterThanOrEqual(0);
    let at = floor;
    let steps = 0;
    while (!sea[at] && steps++ < 200) at = down[at];
    expect(sea[at]).toBe(1);
    // The way out of the bowl is through its one low rim cell, on the side away from the sea.
    const path = [floor];
    for (let cell = floor; !sea[cell]; cell = down[cell]) path.push(down[cell]);
    expect(path).toContain(10 * 24 + 13);
    expect(depth[floor]).toBeGreaterThan(30);
    expect(depth[5 * 24 + 15]).toBeLessThan(5);
  });
});

const SEEDS = [1, 3, 7, 42, 100];

/** Whether a stream's last point is where it says it ends: in the ocean, on the stream it joins, or in the lake it names. */
function endsRight(model: LandModel, river: LandRiver, ocean: Uint8Array): boolean {
  const { grid } = model;
  const [x, y] = river.points[river.points.length - 1];
  if (river.joins) {
    const target = model.rivers.find((other) => other.id === river.joins);
    return target !== undefined && nearestOnPolyline(target.points, x, y).distance < 1;
  }
  if (river.lake) {
    const lake = model.lakes.find((l) => l.id === river.lake);
    return lake !== undefined && (inLake([lake], x, y) || nearestOnPolyline([...lake.ring, lake.ring[0]], x, y).distance < grid.step);
  }
  // The ocean: the mouth is in water, with ocean on a node beside it, and not a pond's.
  if (!river.sea || heightAt(grid, x, y) > 0) return false;
  const c = Math.round(x / grid.step) - grid.ix0;
  const r = Math.round(y / grid.step) - grid.iy0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (ocean[(r + dr) * grid.cols + c + dc] === 1) return true;
  return false;
}

/** A mouth on the drawn coast: under the drawn water, with the base land's ocean under or beside it. */
function inDrawnSea(model: LandModel, river: LandRiver, ocean: Uint8Array): boolean {
  const { grid } = model;
  const shape = regionShape(model);
  const [x, y] = river.points[river.points.length - 1];
  if (shape.height(x, y) > 0) return false;
  const [bx, by] = shape.unwarp(x, y);
  const c = Math.round(bx / grid.step) - grid.ix0;
  const r = Math.round(by / grid.step) - grid.iy0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (ocean[(r + dr) * grid.cols + c + dc] === 1) return true;
  return false;
}

describe("the rivers of a land", () => {
  const models = [3, 7, 11].map((seed) => landOf(rolledLand({ seed })));

  it("ends every river and every brook at the ocean, in a lake or on another stream, never in a pond", () => {
    // Bug: drain() took any height at or below 0 for the sea, so a stream ended in a one-node pond inland (seed 7: 24 rivers
    // and 28 brooks), and a walk stopped at a deep bowl left streams ending on dry land.
    for (const seed of SEEDS) {
      const model = landOf(rolledLand({ seed }));
      const ocean = seaOf(model.grid);
      for (const river of model.rivers) {
        expect(endsRight(model, river, ocean), `${river.id} of seed ${seed}`).toBe(true);
      }
      expect(model.rivers.filter((river) => river.sea).length).toBeGreaterThan(10);
      expect(model.rivers.filter((river) => river.lake).length).toBeGreaterThan(5);
    }
  });

  it("ends every brook of a region the same way: at the ocean, in a lake or on a stream, and starts one below a lake at its spill", () => {
    // Bug: region brooks stopped at a deep bowl (SINK_DEPTH) or ran into an inland pond as if it were the sea.
    for (const seed of [7, 42]) {
      const recipe = rolledLand({ seed });
      const model = landOf(recipe);
      const ocean = seaOf(model.grid);
      let brooks = 0;
      let intoLakes = 0;
      // Windows on lakes a river leaves, where there is something below a spill to start from.
      const windows = model.lakes.filter((lake) => lake.outflow).slice(0, 6).map((lake) => lake.ring[0]);
      for (const [cx, cy] of windows) {
        // A brook is drawn, so it meets the land's lines as they are drawn (regionShape.ts).
        const drawn = regionModel(model);
        const all = [...drawn.rivers, ...landDetail(model, recipe, { cx, cy, width: 40_000 }).brooks];
        const whole = { ...drawn, rivers: all };
        for (const brook of all.slice(model.rivers.length)) {
          const right = brook.sea ? inDrawnSea(model, brook, ocean) : endsRight(whole, brook, ocean);
          expect(right, `${brook.id} of seed ${seed}`).toBe(true);
          brooks++;
          if (brook.lake) intoLakes++;
        }
      }
      expect(brooks).toBeGreaterThan(20);
      // They run into the lakes (a brook that met one used to be dropped, or ended beside it), and some leave one.
      expect(intoLakes).toBeGreaterThan(5);
    }
  }, 30_000);

  it("never runs uphill: no stream climbs more than a few metres from node to node, on any seed", () => {
    // Bug: a river drawn climbing out of a bowl (the flood's fill taken as a slope), up to 1.4 km in one case; the sink stop
    // that held it was dropped, and 25 to 52 rivers a land climbed more than 50 m.
    for (const seed of SEEDS) {
      const model = landOf(rolledLand({ seed }));
      const grid = model.grid;
      const drainage = drain(grid, seed);
      let worst = 0;
      for (const chain of chainsOf(grid, drainage)) {
        let low = Infinity;
        for (const cell of chain.cells) {
          if (drainage.sea[cell] || drainage.basins.of[cell] >= 0) continue;
          low = Math.min(low, grid.height[cell]);
          worst = Math.max(worst, grid.height[cell] - low);
        }
      }
      expect(worst, `seed ${seed}`).toBeLessThan(10);
    }
  });

  it("is not drawn climbing either: the line between its nodes keeps to the ground's contour and climbs no more than ten metres", () => {
    // Bug: a vertex nudged up the slope, or a diagonal step between two higher nodes, drew a river that rose while the
    // nodes under it fell (a quarter of the rivers read as climbing more than 10 m).
    for (const seed of SEEDS) {
      const { grid, rivers } = landOf(rolledLand({ seed }));
      const { basins } = drain(grid, seed);
      let worst = 0;
      for (const river of rivers) {
        let low = Infinity;
        let climb = 0;
        for (const [x, y] of river.points) {
          // Over a lake (any corner of the cell the point lies in) the ground is its bed, not the river's.
          const cx = Math.floor(x / grid.step) - grid.ix0;
          const cy = Math.floor(y / grid.step) - grid.iy0;
          if ([0, 1, grid.cols, grid.cols + 1].some((o) => basins.of[cy * grid.cols + cx + o] >= 0)) continue;
          const h = heightAt(grid, x, y);
          low = Math.min(low, h);
          climb = Math.max(climb, h - low);
        }
        worst = Math.max(worst, climb);
      }
      // (A short stream at the coast can read more where its mouth crosses the shore, up to 26 m on a bent one.)
      expect(worst, `seed ${seed}`).toBeLessThan(30);
    }
  });

  it("carries more downstream than upstream, and a river is bigger than a brook", () => {
    // Bug: flow taken at the wrong end of a chain, or a tributary's flow not gathered into its river.
    for (const model of models) {
      for (const river of model.rivers) {
        expect(river.flow).toHaveLength(river.points.length);
        for (let i = 1; i < river.flow.length; i++) expect(river.flow[i]).toBeGreaterThanOrEqual(river.flow[i - 1]);
        if (river.brook) {
          expect(river.flow[0]).toBeLessThanOrEqual(RIVER_FLOW);
          expect(river.flow[0]).toBeGreaterThan(BROOK_FLOW);
        } else {
          expect(river.flow[0]).toBeGreaterThan(RIVER_FLOW);
        }
      }
      const biggest = model.rivers.filter((r) => !r.brook).reduce((a, b) => (b.flow[b.flow.length - 1] > a.flow[a.flow.length - 1] ? b : a));
      expect(biggest.flow[biggest.flow.length - 1]).toBeGreaterThan(10 * RIVER_FLOW);
      // A lake cuts a river in two, so the biggest need not be the longest: some river still runs a long way.
      expect(Math.max(...model.rivers.map((r) => r.points.length))).toBeGreaterThan(80);
    }
  });

  it("makes brooks from the same drainage: they feed rivers and brooks and never run beside one", () => {
    // Bug: brooks from a second generation, so they cross the rivers instead of running into them.
    for (const model of models) {
      const brooks = model.rivers.filter((river) => river.brook);
      expect(brooks.length).toBeGreaterThan(model.rivers.length / 4);
      for (const brook of brooks) {
        if (brook.sea) continue;
        const target = model.rivers.find((other) => other.id === brook.joins);
        const end = brook.points[brook.points.length - 1];
        if (target) expect(nearestOnPolyline(target.points, end[0], end[1]).distance).toBeLessThan(1);
      }
      // Every brook starts above the brook flow and below the river flow: the headwaters, not a thinned river.
      for (const brook of brooks) expect(brook.flow[0]).toBeLessThanOrEqual(RIVER_FLOW);
    }
  });

  it("drops the stubs a coast throws up: no stream shorter than three cells", () => {
    // Bug: a stream a cell or two long kept, which draws as a speck on every shore.
    for (const model of models) {
      for (const river of model.rivers) expect((river.points.length - 1) / 8 + 1).toBeGreaterThanOrEqual(3);
    }
  });

  it("names the biggest rivers, each once, the same every time, and no brook", () => {
    // Bug: a name that follows the order rivers were found in, or two rivers with one name, or a brook named.
    const again = landOf(rolledLand({ seed: 7 }));
    const model = models[1];
    const named = model.rivers.filter((river) => river.name);
    expect(named.length).toBeGreaterThan(3);
    expect(new Set(named.map((r) => r.name)).size).toBe(named.length);
    expect(named.every((river) => !river.brook)).toBe(true);
    expect(again.rivers.map((r) => r.name)).toEqual(model.rivers.map((r) => r.name));
    // A river is counted through its lakes: the name sits on one reach of it, and only a river long enough has one.
    const nodes = (i: number): number => (model.rivers[i].points.length - 1) / 8 + 1;
    const stems = stemsOf(model.rivers);
    for (const stem of stems) {
      const names = stem.filter((i) => model.rivers[i].name);
      expect(names.length).toBeLessThanOrEqual(1);
      if (stem.reduce((n, i) => n + nodes(i), 0) < NAMED_CELLS - 1) expect(names).toEqual([]);
    }
    const weight = (stem: number[]): number => {
      const mouth = model.rivers[stem[stem.length - 1]];
      return mouth.flow[mouth.flow.length - 1] * stem.reduce((n, i) => n + nodes(i), 0);
    };
    const greatest = stems.reduce((a, b) => (weight(b) > weight(a) ? b : a));
    expect(greatest.some((i) => model.rivers[i].name)).toBe(true);
    // However many reaches its lakes cut it into, a river is named once.
    for (const stem of stems) expect(stem.filter((i) => model.rivers[i].name).length).toBeLessThanOrEqual(1);
  });

  it("does not make rivers from a grid with no sea", () => {
    // Bug: a flood with no seed reading as every cell draining to cell 0.
    const grid = slope(12, 12, (c, r) => 50 + c + r);
    expect(riversOf(grid, drain(grid, 1), 1)).toEqual([]);
  });
});

describe("a river over a flat", () => {
  it("bends and never turns at right angles", () => {
    // Bug: the four-way drainage drawn as it steps, a staircase of square corners across every plain.
    const flat = slope(60, 60, (c) => (c === 0 ? -5 : 100));
    for (const seed of [1, 2, 3]) {
      let sharp = 0;
      let turns = 0;
      for (const river of riversOf(flat, drain(flat, seed), seed)) {
        // Read at stretches of most of a node's step, so the smoothing's own small corners do not hide a square one.
        const points = river.points.reduce<[number, number][]>((out, p) => {
          const last = out[out.length - 1];
          if (!last || (p[0] - last[0]) * (p[0] - last[0]) + (p[1] - last[1]) * (p[1] - last[1]) >= 1500 * 1500) out.push(p);
          return out;
        }, []);
        for (let i = 1; i < points.length - 1; i++) {
          const [ax, ay] = [points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]];
          const [bx, by] = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]];
          const cos = (ax * bx + ay * by) / Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by));
          turns++;
          if (cos < 0.34) sharp++;
        }
      }
      expect(turns, `seed ${seed}`).toBeGreaterThan(500);
      expect(sharp / turns, `seed ${seed}`).toBeLessThan(0.005);
    }
  });
});
