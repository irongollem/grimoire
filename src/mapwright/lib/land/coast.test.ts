import { describe, expect, it } from "vitest";
import { coastOf, contourLines, isRing, shoalsOf, smoothLine } from "@/mapwright/lib/land/coast";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { heightAt, landMasses, landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import type { LandGrid } from "@/mapwright/public/land";

/** A lod-10 grid (1,024 m nodes) 24 by 24 holding whatever `height` says of a node's column and row. */
function gridOf(height: (c: number, r: number) => number): LandGrid {
  const grid = emptyGrid({ x0: 0, y0: 0, x1: 23 * 1024, y1: 23 * 1024 }, 10);
  for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) grid.height[r * grid.cols + c] = height(c, r);
  return grid;
}
const disc = (cx: number, cy: number, radius: number) => (c: number, r: number) => radius - Math.hypot(c - cx, r - cy);

describe("contourLines", () => {
  it("draws an island as one ring that closes exactly", () => {
    // Bug: two cells computing the shared edge's point apart, so a ring does not close and reads as two open lines.
    const lines = contourLines(gridOf(disc(11.5, 11.5, 6)), gridOf(disc(11.5, 11.5, 6)).height, 0);
    expect(lines).toHaveLength(1);
    expect(isRing(lines[0])).toBe(true);
    for (const [x, y] of lines[0]) {
      expect(Math.abs(Math.hypot(x / 1024 - 11.5, y / 1024 - 11.5) - 6)).toBeLessThan(0.45);
    }
  });

  it("puts a point on the line where the height crosses the threshold, by interpolation", () => {
    // Bug: a crossing taken at the middle of the edge, so a coast moves half a step off the ground that makes it.
    const grid = gridOf((c) => c * 100 - 1030);
    const lines = contourLines(grid, grid.height, 0);
    expect(lines).toHaveLength(1);
    // The ramp reaches 0 at column 10.3, which is 10.3 * 1024 metres.
    for (const [x] of lines[0]) expect(x).toBeCloseTo(10.3 * 1024, 6);
  });

  it("makes a ring of an island and one of its lake, and keeps open the land that runs off the grid", () => {
    // Bug: a lake dropped, an island joined to the next, or a line that leaves the grid closed up by mistake.
    const island = (c: number, r: number): number => {
      const ring = 7 - Math.hypot(c - 12, r - 12);
      return ring - 3 > 0 ? -(ring - 3) : ring;
    };
    const lines = contourLines(gridOf(island), gridOf(island).height, 0);
    expect(lines.filter(isRing)).toHaveLength(2);
    const open = contourLines(gridOf((c) => 5 - c), gridOf((c) => 5 - c).height, 0);
    expect(open).toHaveLength(1);
    expect(isRing(open[0])).toBe(false);
    expect(open[0][0][1]).toBe(0);
    expect(open[0][open[0].length - 1][1]).toBe(23 * 1024);
  });

  it("keeps two diagonal islands apart where the corners of one cell are the ambiguous case", () => {
    // Bug: the saddle cell joining its two corners into one line, which would weld two islands.
    const checker = (c: number, r: number): number => (c >= 10 && c <= 11 && r >= 10 && r <= 11 ? ((c + r) % 2 === 0 ? 5 : -5) : -5);
    const lines = contourLines(gridOf(checker), gridOf(checker).height, 0);
    expect(lines).toHaveLength(2);
    expect(lines.every(isRing)).toBe(true);
  });
});

describe("smoothLine", () => {
  it("keeps the ends of an open line and the join of a ring smooth", () => {
    // Bug: an open line shortened at its ends, or a ring cut open at the join it began at.
    const open = smoothLine([[0, 0], [10, 0], [10, 10]], 2);
    expect(open[0]).toEqual([0, 0]);
    expect(open[open.length - 1]).toEqual([10, 10]);
    const ring = smoothLine([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], 1);
    expect(isRing(ring)).toBe(true);
    expect(ring).not.toContainEqual([0, 0]);
  });
});

// (A bent shore carries its steepness with it, so a few more points sit on a step than the noise alone leaves.)
const WORST_OFF_COAST = 240;

describe("the land's coast and soundings", () => {
  const model = landOf(rolledLand({ seed: 7 }));

  it("has a ring for every landmass and every ring is a coast at height zero", () => {
    // Bug: an island with no coastline, or a contour taken at the wrong level.
    const rings = model.coast.filter(isRing);
    expect(rings.length).toBeGreaterThanOrEqual(landMasses(model.grid, 4));
    expect(coastOf(model.grid)).toEqual(model.coast);
    // Smoothing moves a point a fraction of a step off the line it was cut on, and no further.
    // A range running into the sea is a cliff a step wide: the height read at a point there is far from 0 for a few points.
    const off: number[] = [];
    for (const line of model.coast) for (const [x, y] of line) off.push(Math.abs(heightAt(model.grid, x, y)));
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(WORST_OFF_COAST / 6);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(WORST_OFF_COAST);
    expect(off[off.length - 1]).toBeLessThan(WORST_OFF_COAST * 8);
  });

  it("lays two soundings, nested, at their distances off shore", () => {
    // Bug: the soundings swapped or measured from the wrong place, so the shoal is deeper than the deep.
    expect(model.shoals).toHaveLength(2);
    const sample = (x: number, y: number): number => {
      const g = model.grid;
      const fx = x / g.step - g.ix0;
      const fy = y / g.step - g.iy0;
      const c = Math.floor(fx);
      const r = Math.floor(fy);
      const at = (cc: number, rr: number): number => g.shore[rr * g.cols + cc];
      const tx = fx - c;
      const ty = fy - r;
      return (at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - ty) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * ty;
    };
    model.shoals.forEach((lines, k) => {
      expect(lines.length).toBeGreaterThan(0);
      let total = 0;
      let points = 0;
      for (const line of lines) {
        for (const [x, y] of line) {
          total += sample(x, y);
          points++;
        }
      }
      expect(total / points).toBeGreaterThan([1.7, 3.6][k] - 0.4);
      expect(total / points).toBeLessThan([1.7, 3.6][k] + 0.4);
    });
    expect(shoalsOf(model.grid)).toEqual(model.shoals);
  });
});
