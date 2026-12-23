/*
 * What the DM's held rings hold: every stretch of today's border inside one stays where it is in every year. The
 * grain is the cell, so a ring that catches part of the line between two cells holds that whole natural stretch.
 */
import { pairKey } from "@/mapwright/lib/land/cells";
import { ringHas } from "@/mapwright/lib/land/lakes";
import { nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { nearestOnPolyline, polylineBounds } from "@/mapwright/lib/polyline";
import type { LandGrid } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Metres outside a ring still caught: the drawn border is warped a few kilometres off the lattice's line. */
export const HOLD_SLOP = 3_000;

export interface Held {
  /** Both cells of every held segment. */
  cells: Set<number>;
  /** The cell pairs those segments part, by `pairKey`. */
  pairs: Set<number>;
}

export function heldBy(grid: LandGrid, cell: Int16Array, rings: readonly (readonly Point[])[]): Held {
  const held: Held = { cells: new Set(), pairs: new Set() };
  caughtSegments(grid, rings, (u, v) => {
    held.cells.add(cell[u]);
    held.cells.add(cell[v]);
    held.pairs.add(pairKey(cell[u], cell[v]));
  });
  return held;
}

/** Whether a ring holds any border of today at all: what the Lock tool refuses a ring for. Needs no cells. */
export function catchesBorder(grid: LandGrid, ring: readonly Point[]): boolean {
  let caught = false;
  caughtSegments(grid, [ring], () => {
    caught = true;
  });
  return caught;
}

/** Calls `found` for every segment of today's border (two dry 4-neighbours in different realms) a ring catches. */
function caughtSegments(grid: LandGrid, rings: readonly (readonly Point[])[], found: (u: number, v: number) => void): void {
  if (rings.length === 0) return;
  const { cols, rows, realm } = grid;
  const shapes = rings.map((ring) => ({ ring, closed: [...ring, ring[0]], box: polylineBounds(ring, HOLD_SLOP) }));
  const meet = (u: number, v: number): void => {
    if (realm[u] < 0 || realm[v] < 0 || realm[u] === realm[v]) return;
    const x = (nodeX(grid, u) + nodeX(grid, v)) / 2;
    const y = (nodeY(grid, u) + nodeY(grid, v)) / 2;
    const caught = shapes.some(
      ({ ring, closed, box }) =>
        x >= box.x0 &&
        x <= box.x1 &&
        y >= box.y0 &&
        y <= box.y1 &&
        (ringHas(ring, x, y) || nearestOnPolyline(closed, x, y).distance <= HOLD_SLOP),
    );
    if (caught) found(u, v);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c;
      if (c < cols - 1) meet(u, u + 1);
      if (r < rows - 1) meet(u, u + cols);
    }
  }
}
