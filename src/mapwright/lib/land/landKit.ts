/*
 * A test helper: a land recipe with the defaults, and the ground or the whole land of it. Not imported by anything
 * that ships.
 */
import { generateLand } from "@/mapwright/lib/land/generate";
export { heightAt } from "@/mapwright/lib/land/grid";
import {
  DEFAULT_BROKEN,
  DEFAULT_CONTESTED,
  DEFAULT_GROWTH,
  DEFAULT_REALMS,
  DEFAULT_RUGGED,
  DEFAULT_SETTLED,
  DEFAULT_WET,
  DEFAULT_WOODED,
  DEFAULT_LAND_CLIMATE,
  DEFAULT_LANDMASS,
  LAND_SHEET,
  type LandGrid,
  type LandModel,
  type LandRecipe,
} from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

export function rolledLand(overrides: Partial<LandRecipe> = {}): LandRecipe {
  return {
    seed: 7,
    strokes: [],
    pins: [],
    landmass: DEFAULT_LANDMASS,
    broken: DEFAULT_BROKEN,
    climate: { ...DEFAULT_LAND_CLIMATE },
    growth: DEFAULT_GROWTH,
    settled: DEFAULT_SETTLED,
    rugged: DEFAULT_RUGGED,
    wet: DEFAULT_WET,
    wooded: DEFAULT_WOODED,
    realms: DEFAULT_REALMS,
    contested: DEFAULT_CONTESTED,
    holds: [],
    edits: [],
    ...overrides,
  };
}

const made = new Map<string, LandModel>();

/** The land of a recipe, made once per test file: callers must not change it. */
export function landOf(recipe: LandRecipe): LandModel {
  const key = JSON.stringify(recipe);
  let model = made.get(key);
  if (!model) {
    model = generateLand(recipe);
    made.set(key, model);
  }
  return model;
}

/** Whether a node of the grid lies on the sheet (the margin of sea round it does not count). */
function onSheet(grid: LandGrid, c: number, r: number): boolean {
  const x = (grid.ix0 + c) * grid.step;
  const y = (grid.iy0 + r) * grid.step;
  return x >= LAND_SHEET.x0 && x <= LAND_SHEET.x1 && y >= LAND_SHEET.y0 && y <= LAND_SHEET.y1;
}

/** The share of the sheet's nodes that stand above the sea. */
export function landShare(grid: LandGrid): number {
  let land = 0;
  let total = 0;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (!onSheet(grid, c, r)) continue;
      total++;
      if (grid.height[r * grid.cols + c] > 0) land++;
    }
  }
  return land / total;
}

/** How many separate pieces of land of at least `least` nodes, joined four ways. */
export function landMasses(grid: LandGrid, least = 4): number {
  const { cols, rows, height } = grid;
  const seen = new Uint8Array(cols * rows);
  let count = 0;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || height[start] <= 0) continue;
    let size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop() as number;
      size++;
      const c = at % cols;
      const r = (at - c) / cols;
      for (const to of [c > 0 ? at - 1 : -1, c < cols - 1 ? at + 1 : -1, r > 0 ? at - cols : -1, r < rows - 1 ? at + cols : -1]) {
        if (to >= 0 && !seen[to] && height[to] > 0) {
          seen[to] = 1;
          stack.push(to);
        }
      }
    }
    if (size >= least) count++;
  }
  return count;
}

/** The metres of the node at column c, row r. */
export function nodeAt(grid: LandGrid, c: number, r: number): Point {
  return [(grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step];
}

/** The first node, scanning from the middle out, for which `want` holds; throws when none does. */
export function findNode(grid: LandGrid, want: (i: number) => boolean): Point {
  const midC = Math.floor(grid.cols / 2);
  const midR = Math.floor(grid.rows / 2);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    if (!want(i)) continue;
    const c = (i % grid.cols) - midC;
    const r = Math.floor(i / grid.cols) - midR;
    const d = c * c + r * r;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) throw new Error("No node of the grid matched.");
  return nodeAt(grid, best % grid.cols, Math.floor(best / grid.cols));
}
