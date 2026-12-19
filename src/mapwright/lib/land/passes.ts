/*
 * Mountain passes: the low saddles of a chain, where the ground is higher at both ends along the chain and lower at
 * both sides across it. Nobody settles on one; a road crosses a chain by it because the mountains cost a fifth as
 * much within `PASS_REACH` nodes of it (see roads.ts).
 */
import { isLand, nodeOf, nodeX, nodeY, onSheet, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import type { LandGrid, LandPass } from "@/mapwright/public/land";

/** Ridge below which the ground is not part of a chain. */
const CHAIN = 0.3;
/** Nodes either way the saddle is read: its ends along the chain and its sides across. */
const ARM = 2;
/** Metres the ends must stand above the saddle and the sides below it. */
const NOTCH = 120;
/** Nodes apart two passes keep. */
const PASS_APART = 8;
/** Nodes round a pass inside which a road finds the mountains cheap. */
export const PASS_REACH = 2;
/** The most passes a land has by itself, before scaling by the land's share. */
const PASS_LIMIT = 10;

const AXES: readonly (readonly [number, number, number, number])[] = [
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [1, 1, 1, -1],
  [1, -1, 1, 1],
];

interface Saddle {
  index: number;
  depth: number;
}

/** Saddles over the grid, deepest first; the same grid gives the same list. */
function saddlesOf(grid: LandGrid): Saddle[] {
  const { cols, rows, height, ridge } = grid;
  const found: Saddle[] = [];
  for (let r = ARM; r < rows - ARM; r++) {
    for (let c = ARM; c < cols - ARM; c++) {
      const i = r * cols + c;
      if (!isLand(grid, i) || ridge[i] < CHAIN || !onSheet(grid, i, SHEET_INSET)) continue;
      const h = height[i];
      let best = 0;
      for (const [ax, ay, px, py] of AXES) {
        const along = Math.min(
          height[(r + ay * ARM) * cols + c + ax * ARM],
          height[(r - ay * ARM) * cols + c - ax * ARM],
        );
        const across = Math.max(
          height[(r + py * ARM) * cols + c + px * ARM],
          height[(r - py * ARM) * cols + c - px * ARM],
        );
        const depth = Math.min(along - h, h - across);
        if (depth > best) best = depth;
      }
      if (best >= NOTCH) found.push({ index: i, depth: best });
    }
  }
  return found.sort((a, b) => b.depth - a.depth || a.index - b.index);
}

/**
 * The passes the land has by itself: the deepest saddles first, each at least `PASS_APART` nodes from the ones taken,
 * as many as `limit` (the generator scales it with the land's share).
 */
export function passesOf(grid: LandGrid, limit: number): LandPass[] {
  const taken: LandPass[] = [];
  const room = PASS_APART * grid.step;
  for (const { index } of saddlesOf(grid)) {
    if (taken.length >= Math.min(limit, PASS_LIMIT)) break;
    const x = nodeX(grid, index);
    const y = nodeY(grid, index);
    if (taken.some((p) => Math.abs(p.x - x) < room && Math.abs(p.y - y) < room)) continue;
    taken.push({ x, y });
  }
  return taken;
}

/** 1 on every node within `PASS_REACH` of a pass (generated or pinned), else 0. */
export function passReach(grid: LandGrid, passes: readonly LandPass[]): Uint8Array {
  const near = new Uint8Array(grid.cols * grid.rows);
  for (const pass of passes) {
    const at = nodeOf(grid, pass.x, pass.y);
    const c0 = at % grid.cols;
    const r0 = (at - c0) / grid.cols;
    for (let r = Math.max(0, r0 - PASS_REACH); r <= Math.min(grid.rows - 1, r0 + PASS_REACH); r++) {
      for (let c = Math.max(0, c0 - PASS_REACH); c <= Math.min(grid.cols - 1, c0 + PASS_REACH); c++) near[r * grid.cols + c] = 1;
    }
  }
  return near;
}
