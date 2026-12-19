import { describe, expect, it, vi } from "vitest";
import { coastOf } from "@/mapwright/lib/land/coast";
import { landDetail } from "@/mapwright/lib/land/detail";
import { lockedHeight, smoothAt } from "@/mapwright/lib/land/detailCoast";
import { regionModel, regionShape } from "@/mapwright/lib/land/regionShape";
import { groundOf, heightAt } from "@/mapwright/lib/land/grid";
import { inLake } from "@/mapwright/lib/land/lakes";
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
  it("is one coast at every width: a node two windows share is on the same side of sea level in both", () => {
    // Bug: a finer lod that re-reads the height near sea level and moves the shore, so the coast drawn at 169 km is
    // not the one at 30 km, and what stands on it (rivers, roads) is left in the water or short of it.
    const grids = WIDTHS.map((width) => landDetail(model, recipe, view(width)).grid);
    const wide = grids[0];
    let compared = 0;
    let shore = 0;
    for (const grid of grids.slice(1)) {
      const stride = wide.step / grid.step;
      for (let r = 0; r < wide.rows; r++) {
        for (let c = 0; c < wide.cols; c++) {
          const cc = (wide.ix0 + c) * stride - grid.ix0;
          const rr = (wide.iy0 + r) * stride - grid.iy0;
          if (cc < 0 || rr < 0 || cc >= grid.cols || rr >= grid.rows) continue;
          const a = wide.height[r * wide.cols + c];
          expect(Math.sign(grid.height[rr * grid.cols + cc]), `${cc},${rr} at step ${grid.step}`).toBe(Math.sign(a));
          compared++;
          if (Math.abs(a) < 20) shore++;
        }
      }
    }
    expect(compared).toBeGreaterThan(3000);
    expect(shore).toBeGreaterThan(20);
  });

  it("keeps the base's side of sea level away from its coast", () => {
    // Bug: shaping or finer noise that drowns inland ground or raises land out of open sea.
    const { grid } = landDetail(model, recipe, view(30_000));
    let compared = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const x = (grid.ix0 + c) * grid.step;
        const y = (grid.iy0 + r) * grid.step;
        const bc = Math.round(x / model.grid.step) - model.grid.ix0;
        const br = Math.round(y / model.grid.step) - model.grid.iy0;
        const at = br * model.grid.cols + bc;
        if (model.grid.shore[at] + model.grid.edge[at] <= 3 || inLake(model.lakes, x, y)) continue;
        expect(Math.sign(grid.height[r * grid.cols + c]), `${x},${y}`).toBe(Math.sign(heightAt(model.grid, x, y)));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(5_000);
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

  it("holds a height to the coarse one's side of sea level, whatever the finer ground says", () => {
    // Bug: the clamp relative to the wrong size (the fine height's own, not the coarse one's), which lets a fine hill
    // of 40 m lift a sea node of -1 m to land.
    expect(lockedHeight(-1, 40)).toBeLessThanOrEqual(0);
    expect(lockedHeight(1, -40)).toBeGreaterThan(0);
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

  it("puts hardly a road vertex into water that the base land has on land", () => {
    // Bug: roads left where the base drew them (or warped by another rule than the coast), so at region zoom a new bay
    // cuts across them (69 vertices of a land's roads stood in the sea when the window re-read the coast).
    let vertices = 0;
    let wet = 0;
    for (const seed of [1, 3, 7]) {
      const own = rolledLand({ seed });
      const land = landOf(own);
      const drawn = regionModel(land, 1);
      const shape = regionShape(land);
      const centres = [{ x: FRAME.cx, y: FRAME.cy }, ...land.settlements.filter((s) => s.tier >= 1).slice(0, 5)];
      for (const width of [169_000, 60_000]) {
        for (const c of centres) {
          const v = { cx: c.x, cy: c.y, width };
          const { grid } = landDetail(land, own, v);
          for (const road of drawn.roads) {
            for (const [x, y] of road.points) {
              if (!inside(v, [x, y])) continue;
              const [bx, by] = shape.unwarp(x, y);
              if (heightAt(land.grid, bx, by) <= 0) continue;
              vertices++;
              if (heightAt(grid, x, y) <= 0) wet++;
            }
          }
        }
      }
    }
    expect(vertices).toBeGreaterThan(20_000);
    expect(wet / vertices).toBeLessThan(0.005);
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
