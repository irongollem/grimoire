import { describe, expect, it, vi } from "vitest";
import { coastOf } from "@/mapwright/lib/land/coast";
import { landDetail } from "@/mapwright/lib/land/detail";
import { lockedHeight, smoothAt } from "@/mapwright/lib/land/detailCoast";
import { groundOf, heightAt } from "@/mapwright/lib/land/grid";
import { landGround } from "@/mapwright/lib/land/ground";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { viewRect } from "@/mapwright/lib/lattice";
import { SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
import type { LandGrid } from "@/mapwright/public/land";
import type { Point, View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const recipe = rolledLand({ seed: 7 });
const model = landOf(recipe);
const ground = landGround(recipe);
/** A settled stretch of this land's coast (`/dev/mapwright?maker=land&seed=7&view=104448,-153600,<width>`). */
const FRAME = { cx: 104448, cy: -153600 };
const view = (width: number): View => ({ ...FRAME, width });
const WIDTHS = [169_000, 100_000, 60_000, 30_000];
const inside = (v: View, [x, y]: Point): boolean => Math.abs(x - v.cx) <= v.width / 2 && Math.abs(y - v.cy) <= (v.width * SHEET_H) / SHEET_W / 2;

describe("a region's coast", () => {
  it("is the base land's: no node of a window is on the other side of sea level from the base", () => {
    // Bug: a finer lod that re-reads the height near sea level and moves the shore, so the coast drawn at 169 km is
    // not the one at 30 km, and what stands on it (rivers, roads) is left in the water or short of it.
    let compared = 0;
    for (const width of WIDTHS) {
      const { grid } = landDetail(model, recipe, view(width));
      for (let r = 0; r < grid.rows; r++) {
        for (let c = 0; c < grid.cols; c++) {
          const x = (grid.ix0 + c) * grid.step;
          const y = (grid.iy0 + r) * grid.step;
          const base = heightAt(model.grid, x, y);
          const here = grid.height[r * grid.cols + c];
          expect(Math.sign(here), `${x},${y} at ${width}`).toBe(Math.sign(base));
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(20_000);
  });

  it("lets the finer ground differ from the base where it is not near the shore, so the window is still finer", () => {
    // Bug: a lock that copies the base height outright, which makes a region the same coarse land drawn bigger.
    const { grid } = landDetail(model, recipe, view(30_000));
    let finer = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const x = (grid.ix0 + c) * grid.step;
        const y = (grid.iy0 + r) * grid.step;
        const base = heightAt(model.grid, x, y);
        if (Math.abs(base) > 100 && Math.abs(grid.height[r * grid.cols + c] - base) > 1) finer++;
      }
    }
    expect(finer).toBeGreaterThan(200);
  });

  it("holds a height to the base's side of sea level, whatever the finer ground says", () => {
    // Bug: the clamp relative to the wrong size (the fine height's own, not the base's), which lets a fine hill of
    // 40 m lift a base sea node of -1 m to land.
    expect(lockedHeight(model.grid, 40, ...nodeOfSea())).toBeLessThanOrEqual(0);
    expect(lockedHeight(model.grid, -40, ...nodeOfLand())).toBeGreaterThan(0);
  });

  it("takes the shore and the edge from the base smoothly, so a window has no seam on its border", () => {
    // Bug: the shore copied from the nearest base node, a staircase that the sea's wash shows as faint rectangles in
    // open water, and a window whose border disagrees with the land it sits on.
    for (const width of WIDTHS.slice(1)) {
      const { grid } = landDetail(model, recipe, view(width));
      const ring: Point[] = [];
      const x0 = (grid.ix0 + 1) * grid.step;
      const x1 = (grid.ix0 + grid.cols - 2) * grid.step;
      const y0 = (grid.iy0 + 1) * grid.step;
      const y1 = (grid.iy0 + grid.rows - 2) * grid.step;
      for (let k = 0; k <= 40; k++) {
        const t = k / 40;
        ring.push([x0 + t * (x1 - x0), y0], [x0 + t * (x1 - x0), y1], [x0, y0 + t * (y1 - y0)], [x1, y0 + t * (y1 - y0)]);
      }
      for (const [x, y] of ring) {
        expect(smoothAt(grid, grid.shore, x, y), `shore at ${x},${y}`).toBeCloseTo(smoothAt(model.grid, model.grid.shore, x, y), 3);
        expect(smoothAt(grid, grid.edge, x, y), `edge at ${x},${y}`).toBeCloseTo(smoothAt(model.grid, model.grid.edge, x, y), 3);
      }
    }
  });

  it("puts no road vertex into water that the base land does not already have it in", () => {
    // Bug: a window coast that cuts a bay across a road the base drew on land (69 vertices of a land's roads stood in
    // the sea at region zoom).
    let vertices = 0;
    for (const seed of [1, 3, 7]) {
      const own = rolledLand({ seed });
      const land = landOf(own);
      const centres = [{ x: FRAME.cx, y: FRAME.cy }, ...land.settlements.filter((s) => s.tier >= 1).slice(0, 5)];
      for (const width of [169_000, 60_000]) {
        for (const c of centres) {
          const v = { cx: c.x, cy: c.y, width };
          const { grid } = landDetail(land, own, v);
          for (const road of land.roads) {
            for (const [x, y] of road.points) {
              if (!inside(v, [x, y])) continue;
              vertices++;
              expect(heightAt(grid, x, y) <= 0, `${seed} ${road.id} ${x},${y} at ${width}`).toBe(heightAt(land.grid, x, y) <= 0);
            }
          }
        }
      }
    }
    expect(vertices).toBeGreaterThan(5000);
  }, 60_000);

  it("is what an unlocked window would not be: the raw finer ground does move the coast", () => {
    // Bug: all of the above passing because the finer ground never disagreed with the base at all.
    const rect = viewRect(view(30_000), SHEET_W / SHEET_H);
    const raw: LandGrid = groundOf(ground, rect, 8);
    let flipped = 0;
    for (let r = 0; r < raw.rows; r++) {
      for (let c = 0; c < raw.cols; c++) {
        const x = (raw.ix0 + c) * raw.step;
        const y = (raw.iy0 + r) * raw.step;
        if (Math.sign(raw.height[r * raw.cols + c]) !== Math.sign(heightAt(model.grid, x, y))) flipped++;
      }
    }
    expect(flipped).toBeGreaterThan(0);
    expect(coastOf(raw).length).toBeGreaterThan(0);
  });
});

/** A base node that is sea and one that is land, found by reading the grid. */
function nodeOfSea(): [number, number] {
  return nodeWhere((h) => h < -0.5 && h > -3);
}
function nodeOfLand(): [number, number] {
  return nodeWhere((h) => h > 0.5 && h < 3);
}
function nodeWhere(test: (h: number) => boolean): [number, number] {
  const { grid } = model;
  for (let i = 0; i < grid.height.length; i++) {
    if (test(grid.height[i])) return [(grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + Math.floor(i / grid.cols)) * grid.step];
  }
  throw new Error("The test land has no such node.");
}
