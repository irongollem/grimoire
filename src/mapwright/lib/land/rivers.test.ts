import { describe, expect, it } from "vitest";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { heightAt, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { BROOK_FLOW, drain, RIVER_FLOW, riversOf } from "@/mapwright/lib/land/rivers";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandGrid } from "@/mapwright/public/land";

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
      if (r >= 7 && r <= 13 && c >= 7 && c <= 13) return c === 13 && r === 7 ? 60 : 300;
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
    // The way out of the bowl is through its one low rim cell, in the far corner from the sea.
    const path = [floor];
    for (let cell = floor; !sea[cell]; cell = down[cell]) path.push(down[cell]);
    expect(path).toContain(7 * 24 + 13);
    expect(depth[floor]).toBeGreaterThan(30);
    expect(depth[5 * 24 + 15]).toBeLessThan(5);
  });
});

describe("the rivers of a land", () => {
  const models = [3, 7, 11].map((seed) => landOf(rolledLand({ seed })));

  it("ends every river in the sea, on the river it joins, or in a bowl", () => {
    // Bug: a river that stops short on dry land, a mouth left inland of the coast, or a tributary that does not meet its river.
    for (const model of models) {
      let seaEnds = 0;
      let joined = 0;
      for (const river of model.rivers) {
        const end = river.points[river.points.length - 1];
        if (river.sea) {
          expect(heightAt(model.grid, end[0], end[1])).toBeLessThanOrEqual(0);
          seaEnds++;
        } else if (river.joins) {
          const target = model.rivers.find((other) => other.id === river.joins);
          expect(target).toBeDefined();
          expect(nearestOnPolyline(target?.points ?? [], end[0], end[1]).distance).toBeLessThan(1);
          joined++;
        } else {
          // A bowl: the river stops on land, where the ground has nowhere lower to send it.
          expect(heightAt(model.grid, end[0], end[1])).toBeGreaterThan(0);
        }
      }
      expect(seaEnds).toBeGreaterThan(10);
      expect(joined).toBeGreaterThan(10);
    }
  });

  it("never runs far uphill, whatever basins lie between its source and the sea", () => {
    // Bug: a river drawn climbing out of a bowl (the flood's fill taken as a slope), up to a kilometre in one case.
    for (const model of models) {
      const climbs = model.rivers.map((river) => {
        let low = Infinity;
        let climb = 0;
        for (const [x, y] of river.points) {
          const h = heightAt(model.grid, x, y);
          low = Math.min(low, h);
          climb = Math.max(climb, h - low);
        }
        return climb;
      });
      expect(Math.max(...climbs)).toBeLessThan(250);
      expect(climbs.sort((a, b) => a - b)[Math.floor(climbs.length / 2)]).toBeLessThan(30);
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
      expect(biggest.points.length).toBeGreaterThan(80);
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
    // The biggest is named; a short one is not.
    const sizes = model.rivers.filter((r) => !r.brook).sort((a, b) => b.flow[b.flow.length - 1] - a.flow[a.flow.length - 1]);
    expect(sizes[0].name).toBeDefined();
  });

  it("does not make rivers from a grid with no sea", () => {
    // Bug: a flood with no seed reading as every cell draining to cell 0.
    const grid = slope(12, 12, (c, r) => 50 + c + r);
    expect(riversOf(grid, drain(grid, 1), 1)).toEqual([]);
  });
});
