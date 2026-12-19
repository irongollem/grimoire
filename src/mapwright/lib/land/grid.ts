/*
 * The land's ground on a lattice: every channel of `LandGrid`, at any lod over any rect. The base grid is the same
 * function at the base lod over the sheet and its margin; a region's window is the same call at a finer lod, so
 * nothing of the coarse grid moves when a window refines it.
 */
import { nodeCeil, nodeFloor, stepOf } from "@/mapwright/lib/lattice";
import type { LandGround } from "@/mapwright/lib/land/ground";
import { MAX_WINDOW_NODES } from "@/mapwright/lib/terrain";
import type { LandGrid } from "@/mapwright/public/land";
import type { Rect } from "@/mapwright/public/types";

const ORTHOGONAL = 1;
const DIAGONAL = 1.4142135623730951;
/** Further than any chamfer can reach on a lattice of 2048 nodes. */
const FAR = 1e6;

/**
 * Two-pass chamfer distance, in whole cells, from the cells that start at 0 (the rest start at FAR).
 * Orthogonal steps cost 1 and diagonal ones sqrt(2), the canvas's own measure.
 */
export function chamfer(distance: Float32Array, cols: number, rows: number): Float32Array {
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      let best = distance[i];
      if (r > 0) {
        best = Math.min(best, distance[i - cols] + ORTHOGONAL);
        if (c > 0) best = Math.min(best, distance[i - cols - 1] + DIAGONAL);
        if (c < cols - 1) best = Math.min(best, distance[i - cols + 1] + DIAGONAL);
      }
      if (c > 0) best = Math.min(best, distance[i - 1] + ORTHOGONAL);
      distance[i] = best;
    }
  }
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = cols - 1; c >= 0; c--) {
      const i = r * cols + c;
      let best = distance[i];
      if (r < rows - 1) {
        best = Math.min(best, distance[i + cols] + ORTHOGONAL);
        if (c > 0) best = Math.min(best, distance[i + cols - 1] + DIAGONAL);
        if (c < cols - 1) best = Math.min(best, distance[i + cols + 1] + DIAGONAL);
      }
      if (c < cols - 1) best = Math.min(best, distance[i + 1] + ORTHOGONAL);
      distance[i] = best;
    }
  }
  return distance;
}

/** An empty grid on the lod's nodes that hold `rect`. */
export function emptyGrid(rect: Rect, lod: number): LandGrid {
  if (!(rect.x1 >= rect.x0 && rect.y1 >= rect.y0)) throw new Error("A land window's rect is inside out or not a number.");
  const ix0 = nodeFloor(rect.x0, lod);
  const iy0 = nodeFloor(rect.y0, lod);
  const cols = nodeCeil(rect.x1, lod) - ix0 + 1;
  const rows = nodeCeil(rect.y1, lod) - iy0 + 1;
  if (cols * rows > MAX_WINDOW_NODES) throw new Error(`A ${cols} by ${rows} land window is too large; ask for a coarser lod.`);
  const size = cols * rows;
  return {
    lod,
    step: stepOf(lod),
    ix0,
    iy0,
    cols,
    rows,
    height: new Float32Array(size),
    ridge: new Float32Array(size),
    warmth: new Float32Array(size),
    wetness: new Float32Array(size),
    biome: new Uint8Array(size),
    cover: new Uint8Array(size),
    shore: new Float32Array(size),
    realm: new Int8Array(size).fill(-1),
    edge: new Float32Array(size),
  };
}

/**
 * The ground over `rect` at `lod`. `shore` counts whole cells off the coast over the sea; `edge` the cells in from
 * it over the land (the realm borders come into it later); `realm` is -1 until the realms are laid.
 */
export function groundOf(ground: LandGround, rect: Rect, lod: number): LandGrid {
  const grid = emptyGrid(rect, lod);
  const { cols, rows, step, ix0, iy0 } = grid;
  for (let r = 0; r < rows; r++) {
    const y = (iy0 + r) * step;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const point = ground.sample((ix0 + c) * step, y, lod);
      grid.height[i] = point.height;
      grid.ridge[i] = point.ridge;
      grid.warmth[i] = point.warmth;
      grid.wetness[i] = point.wetness;
      grid.biome[i] = point.biome;
      grid.cover[i] = point.cover;
    }
  }
  shoreOf(grid);
  return grid;
}

/** Fills `shore` and `edge` from the height: sea is below the datum or at it, land above. */
export function shoreOf(grid: LandGrid): void {
  const { cols, rows, height } = grid;
  const toLand = new Float32Array(cols * rows);
  const toSea = new Float32Array(cols * rows);
  for (let i = 0; i < toLand.length; i++) {
    const land = height[i] > 0;
    toLand[i] = land ? 0 : FAR;
    toSea[i] = land ? FAR : 0;
  }
  grid.shore.set(chamfer(toLand, cols, rows));
  grid.edge.set(chamfer(toSea, cols, rows));
  for (let i = 0; i < toLand.length; i++) {
    if (height[i] > 0) grid.shore[i] = 0;
    else grid.edge[i] = 0;
  }
}

/** The grid's height at a point in metres, bilinear between its four nodes (clamped to the grid's edge). */
export function heightAt(grid: LandGrid, x: number, y: number): number {
  const fx = x / grid.step - grid.ix0;
  const fy = y / grid.step - grid.iy0;
  const c = Math.max(0, Math.min(grid.cols - 2, Math.floor(fx)));
  const r = Math.max(0, Math.min(grid.rows - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - c));
  const ty = Math.max(0, Math.min(1, fy - r));
  const at = (cc: number, rr: number): number => grid.height[rr * grid.cols + cc];
  const north = at(c, r) + tx * (at(c + 1, r) - at(c, r));
  const south = at(c, r + 1) + tx * (at(c + 1, r + 1) - at(c, r + 1));
  return north + ty * (south - north);
}
