/*
 * Where a settlement makes sense: every land node that is not a mountain scored by what a place wants (a coast, a
 * river, a river's mouth, a harbour, a crossing, the foot of a pass) less what it dislikes (forest, height, cold, a
 * desert away from water). The canvas's formula, retuned for the finer lattice. A site records why it was good.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { isLand, latticeOf, onRiver, onSheet, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { GROUND_METRES } from "@/mapwright/lib/land/params";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { ln } from "@/mapwright/lib/transcendental";
import type { LandGrid, LandPass, SiteKind } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

export const SITE_HASH = stage("land.site");

/** Ridge above which nobody settles: inside a mountain. */
export const MOUNTAIN_RIDGE = 0.24;
/** A river carrying this much is too big to ford: a road bridges it at a cost. */
export const BRIDGE_FLOW = 200;
/** Nodes round a node in which sea makes it a coast, and the harbour window's radius. */
const COAST_REACH = 2;
const HARBOUR_REACH = 3;
/** The share of a harbour window that must be land for a bay to hold the shore. */
const HARBOUR_LAND = 0.62;
/** Nodes round a pass in which the foot of the pass is a site. */
const PASS_FOOT = 3;

export interface Candidate {
  index: number;
  score: number;
  /** A position hash, 0..1: the tie-break and what dates the settlement. */
  hash: number;
  kind: SiteKind;
  coast: boolean;
}

function seaNear(grid: LandGrid, c: number, r: number, reach: number): boolean {
  const { cols, height } = grid;
  return (
    height[r * cols + c - reach] <= 0 ||
    height[r * cols + c + reach] <= 0 ||
    height[(r - reach) * cols + c] <= 0 ||
    height[(r + reach) * cols + c] <= 0
  );
}

function landShareAround(grid: LandGrid, c: number, r: number, reach: number): number {
  let land = 0;
  let total = 0;
  for (let dr = -reach; dr <= reach; dr++) {
    for (let dc = -reach; dc <= reach; dc++) {
      total++;
      if (grid.height[(r + dr) * grid.cols + c + dc] > 0) land++;
    }
  }
  return land / total;
}

export function candidatesOf(
  grid: LandGrid,
  riverFlow: Float32Array,
  passes: readonly LandPass[],
  seed: Seed,
): Candidate[] {
  const { cols, rows, height, ridge, cover, warmth, biome } = grid;
  const near = new Uint8Array(cols * rows);
  for (const pass of passes) {
    const pc = Math.round(pass.x / grid.step) - grid.ix0;
    const pr = Math.round(pass.y / grid.step) - grid.iy0;
    for (let r = Math.max(0, pr - PASS_FOOT); r <= Math.min(rows - 1, pr + PASS_FOOT); r++) {
      for (let c = Math.max(0, pc - PASS_FOOT); c <= Math.min(cols - 1, pc + PASS_FOOT); c++) near[r * cols + c] = 1;
    }
  }
  const out: Candidate[] = [];
  for (let r = HARBOUR_REACH; r < rows - HARBOUR_REACH; r++) {
    for (let c = HARBOUR_REACH; c < cols - HARBOUR_REACH; c++) {
      const i = r * cols + c;
      if (!isLand(grid, i) || ridge[i] > MOUNTAIN_RIDGE || !onSheet(grid, i, SHEET_INSET)) continue;
      const coast = seaNear(grid, c, r, COAST_REACH);
      const river = onRiver(riverFlow, i);
      const mouth = coast && river;
      const harbour = coast && landShareAround(grid, c, r, HARBOUR_REACH) >= HARBOUR_LAND;
      const crossing = river && riverFlow[i] < BRIDGE_FLOW;
      const foot = near[i] === 1;
      let score = (coast ? 0.75 : 0) + (mouth ? 1.2 : 0) + (harbour ? 0.5 : 0) + (crossing ? 0.3 : 0) + (foot ? 0.5 : 0);
      if (river) score += 0.6 + 0.55 * ln(riverFlow[i] / RIVER_FLOW);
      if (cover[i] !== 0) score -= 0.5;
      score -= (height[i] / GROUND_METRES) * 2.5;
      if (warmth[i] < 0.2) score -= 2.4;
      if (biome[i] === BIOME_INDEX.sand && !river) score -= 1.5;
      const kind: SiteKind = mouth
        ? "mouth"
        : harbour
          ? "harbour"
          : crossing
            ? "crossing"
            : foot
              ? "pass"
              : river
                ? "river"
                : coast
                  ? "coast"
                  : "plain";
      const [ix, iy] = latticeOf(grid, i);
      out.push({ index: i, score, hash: rand01(seed, SITE_HASH, ix, iy), kind, coast });
    }
  }
  return out;
}
