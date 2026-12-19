/*
 * The coast a region keeps. A finer lod re-reads the height between the base land's nodes, and where the land is near
 * sea level a finer noise can put the shore somewhere else: rivers then stop short of it, roads stand in the water
 * and the line the base drew no longer bounds the wash. Decision 12 says the finer level refines without moving what the
 * coarser one drew, so the window's height may differ from the base's only away from the shore: the base's own
 * (bilinear) height is the floor of what it may say, and the finer value is allowed to stray from it by no more than
 * that height's own size, which can never carry it across zero, and the cells the coast crosses are the base's exactly
 * (`lockToBase`). The coast of the window is therefore the base coast.
 * The channels that are not the ground's own are read from the base grid, smoothly, so a window has no seam.
 */
import { heightAt } from "@/mapwright/lib/land/grid";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import type { LandGrid } from "@/mapwright/public/land";

/** How much of the base's height the finer one may add or take away: under 1, so the sign is always the base's. */
const STRAY = 0.9;

/** The base grid's value of a channel at a point, bilinear between its four nodes (clamped to the grid's edge). */
export function smoothAt(base: LandGrid, channel: Float32Array, x: number, y: number): number {
  const fx = x / base.step - base.ix0;
  const fy = y / base.step - base.iy0;
  const c = Math.max(0, Math.min(base.cols - 2, Math.floor(fx)));
  const r = Math.max(0, Math.min(base.rows - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - c));
  const ty = Math.max(0, Math.min(1, fy - r));
  const at = (cc: number, rr: number): number => channel[rr * base.cols + cc];
  const north = at(c, r) + tx * (at(c + 1, r) - at(c, r));
  const south = at(c, r + 1) + tx * (at(c + 1, r + 1) - at(c, r + 1));
  return north + ty * (south - north);
}

/** A height read from the finer ground, held to the side of sea level that the base land has at the same point. */
export function lockedHeight(base: LandGrid, fine: number, x: number, y: number): number {
  const coarse = heightAt(base, x, y);
  const room = STRAY * Math.abs(coarse);
  const lift = fine - coarse;
  return coarse + (lift > room ? room : lift < -room ? -room : lift);
}

/**
 * Holds a window's heights to the base's coast and takes its shore, edge and realm from the base grid. A cell of the
 * window that the base's own coast crosses takes the base's height at all four corners, so inside it the window is the
 * base's bilinear height exactly and the zero contour is the base's, not a neighbour of it; every other cell keeps its
 * finer height, held to the base's side of sea level, so it cannot hold a coast of its own.
 */
export function lockToBase(grid: LandGrid, base: LandGrid): void {
  const { cols, rows } = grid;
  const coarse = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) coarse[r * cols + c] = heightAt(base, (grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step);
  }
  const pinned = new Uint8Array(cols * rows);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      const land = (coarse[i] > 0 ? 1 : 0) + (coarse[i + 1] > 0 ? 1 : 0) + (coarse[i + cols] > 0 ? 1 : 0) + (coarse[i + cols + 1] > 0 ? 1 : 0);
      if (land === 0 || land === 4) continue;
      pinned[i] = pinned[i + 1] = pinned[i + cols] = pinned[i + cols + 1] = 1;
    }
  }
  const stride = Math.max(1, Math.round(base.step / grid.step));
  for (let r = 0; r < rows; r++) {
    const y = (grid.iy0 + r) * grid.step;
    for (let c = 0; c < cols; c++) {
      const x = (grid.ix0 + c) * grid.step;
      const to = r * cols + c;
      // A node the base has keeps the base's height, the cuts its drainage made included.
      const shared = (grid.ix0 + c) % stride === 0 && (grid.iy0 + r) % stride === 0;
      const at = nodeOf(base, x, y);
      const made = grid.height[to];
      grid.height[to] = pinned[to] === 1 || shared ? coarse[to] : lockedHeight(base, made, x, y);
      // What grows on the node goes with its height: the base's where the node is the base's own, or where the
      // base moved it across the shore (a bent coast).
      if (shared || made > 0 !== grid.height[to] > 0) {
        grid.ridge[to] = base.ridge[at];
        grid.warmth[to] = base.warmth[at];
        grid.wetness[to] = base.wetness[at];
        grid.biome[to] = base.biome[at];
        grid.cover[to] = base.cover[at];
      }
      grid.shore[to] = smoothAt(base, base.shore, x, y);
      grid.edge[to] = smoothAt(base, base.edge, x, y);
      grid.realm[to] = base.realm[at];
    }
  }
}
