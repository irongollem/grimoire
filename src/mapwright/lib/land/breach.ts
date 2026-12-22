/*
 * Cuts the way out of every bowl that holds no lake, into the heights themselves, so the land drains on its raw ground:
 * walking the drainage from the heads down, no node is left higher than one that drains into it. A lake counts as its
 * surface, and the sea is never touched. A cut can lower a lake's rim and leave less of a lake, so the drainage is
 * worked again until nothing is left to cut.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { drain, type Drainage } from "@/mapwright/lib/land/rivers";
import type { LandGrid } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** Metres a cut falls from node to node: more than the flood's own slack, so it never reads a cut as a bowl. */
const FALL = 0.1;
/** Metres a speck of water that holds no lake is filled to. */
const FILL = 1;
/** A guard only: cuts only lower heights, and a few passes settle every land seen. */
const PASSES = 16;

/** One pass of cuts down `drainage`; true when a height changed. */
function cut(grid: LandGrid, drainage: Drainage): boolean {
  const { height } = grid;
  const { down, order, sea, basins } = drainage;
  let changed = false;
  for (let i = 0; i < height.length; i++) {
    if (sea[i] || basins.of[i] >= 0 || height[i] > 0) continue;
    height[i] = FILL;
    changed = true;
  }
  // The flood reached a node's parent first, so backwards every node is settled before the one it drains to.
  for (let k = order.length - 1; k >= 0; k--) {
    const cell = order[k];
    const to = down[cell];
    if (to < 0 || sea[to] || basins.of[to] >= 0) continue;
    const lake = basins.of[cell];
    const from = lake >= 0 ? basins.list[lake].level : height[cell];
    if (height[to] <= from) continue;
    const next = from > 2 * FALL ? from - FALL : from;
    height[to] = next;
    changed = true;
  }
  return changed;
}

/** Breaches `grid` in place and returns the drainage of what is left. */
export function breach(grid: LandGrid, seed: Seed, dials: Dials = NEUTRAL_DIALS): Drainage {
  let drainage = drain(grid, seed, dials);
  for (let pass = 0; pass < PASSES && cut(grid, drainage); pass++) drainage = drain(grid, seed, dials);
  return drainage;
}
