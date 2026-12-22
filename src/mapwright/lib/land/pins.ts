/*
 * The DM's marks outrank the generator. A pinned settlement stands exactly where it was put; on water it is nudged to
 * the nearest land within `NUDGE` nodes, or kept where it is and marked isolated: a pin is never dropped. A pass and a
 * ruin stand exactly where they were put. The generator's own sites keep their distance from every pinned settlement.
 */
import { colOf, isLand, latticeOf, nodeOf, nodeX, nodeY, rowOf } from "@/mapwright/lib/land/nodes";
import { heightAt } from "@/mapwright/lib/land/grid";
import type { LandGrid, LandPass, LandPinKind, LandRuin } from "@/mapwright/public/land";
import type { Pin } from "@/mapwright/public/types";

/** Nodes a pin on water looks round for land. */
const NUDGE = 4;

export interface PinnedSettlement {
  pin: Pin<LandPinKind>;
  tier: 1 | 2 | 3;
  x: number;
  y: number;
  /** Lattice position of the node it was read from, for its name and its hash. */
  lattice: [number, number];
  isolated: boolean;
}

export interface PinnedPlaces {
  settlements: PinnedSettlement[];
  passes: LandPass[];
  ruins: LandRuin[];
}

const TIER_OF = { capital: 3, city: 2, place: 1 } as const;

/** The nearest land node to (x, y) within NUDGE nodes, ties to the lower index; -1 when there is none. */
export function nearestLand(grid: LandGrid, x: number, y: number): number {
  const at = nodeOf(grid, x, y);
  const c0 = colOf(grid, at);
  const r0 = rowOf(grid, at);
  let best = -1;
  let bestD = Infinity;
  for (let r = Math.max(0, r0 - NUDGE); r <= Math.min(grid.rows - 1, r0 + NUDGE); r++) {
    for (let c = Math.max(0, c0 - NUDGE); c <= Math.min(grid.cols - 1, c0 + NUDGE); c++) {
      const i = r * grid.cols + c;
      if (!isLand(grid, i)) continue;
      const dx = nodeX(grid, i) - x;
      const dy = nodeY(grid, i) - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  return best;
}

export function pinnedPlaces(grid: LandGrid, pins: readonly Pin<LandPinKind>[]): PinnedPlaces {
  const out: PinnedPlaces = { settlements: [], passes: [], ruins: [] };
  for (const pin of pins) {
    if (pin.kind === "pass") {
      out.passes.push({ x: pin.x, y: pin.y, pin: pin.id });
    } else if (pin.kind === "ruin") {
      out.ruins.push({ x: pin.x, y: pin.y, pin: pin.id });
    } else {
      const wet = heightAt(grid, pin.x, pin.y) <= 0;
      const land = wet ? nearestLand(grid, pin.x, pin.y) : -1;
      const x = land >= 0 ? nodeX(grid, land) : pin.x;
      const y = land >= 0 ? nodeY(grid, land) : pin.y;
      out.settlements.push({
        pin,
        tier: TIER_OF[pin.kind],
        x,
        y,
        lattice: latticeOf(grid, nodeOf(grid, x, y)),
        isolated: wet && land < 0,
      });
    }
  }
  return out;
}
