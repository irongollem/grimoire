import { cellKey, type CellKey } from "../../types/dungeonMap.types.ts";
import { createOccupancy } from "./occupancy.ts";

type Cell = { x: number; y: number };

/** A token already on the map: its top-left square and its cells per side. */
export interface Occupant {
  position: Cell;
  footprint: number;
}

/** How far from the target (in squares) the search looks before it gives up and keeps the target. */
const MAX_RING = 12;

const EPS = 1e-6;

function overlaps(a: Cell, aSize: number, b: Occupant): boolean {
  return (
    a.x < b.position.x + b.footprint - EPS &&
    b.position.x < a.x + aSize - EPS &&
    a.y < b.position.y + b.footprint - EPS &&
    b.position.y < a.y + aSize - EPS
  );
}

/**
 * Where a token dropped at `target` lands: the target itself when its space is free, else the free spot nearest to it.
 * Space is counted in half squares (`createOccupancy`), so a Tiny token can still share a square with others, and the
 * search only walks the lattice the token sits on (half squares for Tiny, whole squares otherwise). The mover's own
 * space is not in `others`, so a token nudged by one square is not blocked by where it stands. `bounds` is the map's size
 * in squares; nothing lands past it. When nothing near is free the target is returned unchanged: the DM is never refused.
 */
export function nearestFree(input: {
  target: Cell;
  footprint: number;
  others: readonly Occupant[];
  bounds?: { cols: number; rows: number } | null;
}): Cell {
  const { target, footprint, others, bounds } = input;
  const inside = (c: Cell) =>
    !bounds || (c.x >= 0 && c.y >= 0 && c.x + footprint <= bounds.cols + EPS && c.y + footprint <= bounds.rows + EPS);
  if (inside(target) && !others.some((o) => overlaps(target, footprint, o))) return target;

  const step = footprint < 1 ? 0.5 : 1;
  const reach = MAX_RING + Math.ceil(footprint) + 1;
  const available = new Set<CellKey>();
  const x0 = Math.floor(target.x) - reach;
  const y0 = Math.floor(target.y) - reach;
  for (let y = y0; y <= y0 + reach * 2; y++) {
    for (let x = x0; x <= x0 + reach * 2; x++) {
      if (!bounds || (x >= 0 && y >= 0 && x < bounds.cols && y < bounds.rows)) available.add(cellKey(x, y));
    }
  }
  const { fits, claim } = createOccupancy(available);
  for (const o of others) claim(o.position.x, o.position.y, o.footprint);

  const spots: { at: Cell; d: number }[] = [];
  const lo = (v: number) => Math.round((v - MAX_RING) / step) * step;
  for (let y = lo(target.y); y <= target.y + MAX_RING; y += step) {
    for (let x = lo(target.x); x <= target.x + MAX_RING; x += step) {
      spots.push({ at: { x, y }, d: Math.hypot(x - target.x, y - target.y) });
    }
  }
  // Nearest first; ties in reading order so the same drop always lands in the same place.
  spots.sort((a, b) => a.d - b.d || a.at.y - b.at.y || a.at.x - b.at.x);
  const found = spots.find((s) => fits(s.at.x, s.at.y, footprint));
  return found ? found.at : target;
}
