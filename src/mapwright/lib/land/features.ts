/*
 * The names a land letters on itself: its highest ground, its deepest wood, its widest water, its long ranges and
 * its deserts. Each is a place on the base grid found from the fields (no randomness in where), named by the
 * position hash, and spaced apart from its own kind.
 */
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { GRID_MARGIN } from "@/mapwright/lib/land/params";
import { oceanOf } from "@/mapwright/lib/land/sites";
import { desertName, peakName, rangeName, seaName, woodName } from "@/mapwright/lib/land/names";
import type { LandFeature, LandGrid } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** Cells inside the sheet's own edge that no feature is set on. */
const KEEP_OFF = 6;
const SCAN_STEP = 3;
/** How far round a cell the score looks, and how often it samples (the canvas's own: 8 and 2). */
const AROUND = 8;
const AROUND_STEP = 2;

interface Spot {
  c: number;
  r: number;
  value: number;
}

/** The best-scoring cells, each at least `gap` cells from those before it, best first. */
function spots(grid: LandGrid, score: (c: number, r: number) => number, count: number, gap: number): Spot[] {
  const { cols, rows } = grid;
  const lo = GRID_MARGIN + KEEP_OFF;
  const got: Spot[] = [];
  for (let n = 0; n < count; n++) {
    let best: Spot | null = null;
    for (let r = lo; r < rows - lo; r += SCAN_STEP) {
      for (let c = lo; c < cols - lo; c += SCAN_STEP) {
        const value = score(c, r);
        if (value <= (best?.value ?? 0)) continue;
        let clear = true;
        for (const other of got) {
          const dx = c - other.c;
          const dy = r - other.r;
          if (dx * dx + dy * dy < gap * gap) {
            clear = false;
            break;
          }
        }
        if (clear) best = { c, r, value };
      }
    }
    if (!best) break;
    got.push(best);
  }
  return got;
}

/** A sum over the cells round one, sampled every other cell. */
function around(grid: LandGrid, c: number, r: number, at: (i: number) => number): number {
  let sum = 0;
  for (let dr = -AROUND; dr <= AROUND; dr += AROUND_STEP) {
    for (let dc = -AROUND; dc <= AROUND; dc += AROUND_STEP) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= grid.cols || rr >= grid.rows) continue;
      sum += at(rr * grid.cols + cc);
    }
  }
  return sum;
}

/** Connected cells (four ways) of a kind; returns each region's cells. */
function regions(grid: LandGrid, inside: (i: number) => boolean): number[][] {
  const { cols, rows } = grid;
  const seen = new Uint8Array(cols * rows);
  const found: number[][] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !inside(start)) continue;
    const cells: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop() as number;
      cells.push(at);
      const c = at % cols;
      const r = (at - c) / cols;
      const next = [c > 0 ? at - 1 : -1, c < cols - 1 ? at + 1 : -1, r > 0 ? at - cols : -1, r < rows - 1 ? at + cols : -1];
      for (const to of next) {
        if (to < 0 || seen[to] || !inside(to)) continue;
        seen[to] = 1;
        stack.push(to);
      }
    }
    found.push(cells);
  }
  return found;
}

/** The cell of a region nearest its centre of mass, so the name sits on the region and not off it. */
function centreOf(grid: LandGrid, cells: readonly number[]): { c: number; r: number } {
  const { cols } = grid;
  let sc = 0;
  let sr = 0;
  for (const at of cells) {
    sc += at % cols;
    sr += (at - (at % cols)) / cols;
  }
  const mc = sc / cells.length;
  const mr = sr / cells.length;
  let best = cells[0];
  let bestD = Infinity;
  for (const at of cells) {
    const c = at % cols;
    const r = (at - c) / cols;
    const d = (c - mc) * (c - mc) + (r - mr) * (r - mr);
    if (d < bestD || (d === bestD && at < best)) {
      bestD = d;
      best = at;
    }
  }
  return { c: best % cols, r: (best - (best % cols)) / cols };
}

/** The summit of the ground round a cell: the highest node within `reach` cells of it. */
function summitNear(grid: LandGrid, c: number, r: number, reach: number): { c: number; r: number } {
  let top = { c, r };
  let high = -Infinity;
  for (let rr = Math.max(0, r - reach); rr <= Math.min(grid.rows - 1, r + reach); rr++) {
    for (let cc = Math.max(0, c - reach); cc <= Math.min(grid.cols - 1, c + reach); cc++) {
      const h = grid.height[rr * grid.cols + cc];
      if (h > high) {
        high = h;
        top = { c: cc, r: rr };
      }
    }
  }
  return top;
}

/** The share of land within WIDE cells of a cell, sampled every fourth. */
const WIDE = 16;
function landShare(grid: LandGrid, c: number, r: number): number {
  let land = 0;
  let n = 0;
  for (let dr = -WIDE; dr <= WIDE; dr += 4) {
    for (let dc = -WIDE; dc <= WIDE; dc += 4) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= grid.cols || rr >= grid.rows) continue;
      n++;
      if (grid.height[rr * grid.cols + cc] > 0) land++;
    }
  }
  return n > 0 ? land / n : 0;
}

/** Cells off shore past which water is as wide as it counts, and the least that makes a sea; and the land's weight. */
const SEA_REACH = 14;
const SEA_LEAST = 5;
const SEA_LAND = 40;
const PEAKS = 2;
const WOODS = 3;
const SEAS = 2;
const RANGES = 3;
const DESERTS = 2;
/** Cells of mountain a range needs, and of sand a desert. */
const RANGE_CELLS = 60;
const DESERT_CELLS = 150;

export function featuresOf(grid: LandGrid, seed: Seed): LandFeature[] {
  const { cols, ix0, iy0, step, height, ridge, cover, shore, biome } = grid;
  const taken = new Set<string>();
  const out: LandFeature[] = [];
  const place = (c: number, r: number): { x: number; y: number; gx: number; gy: number } => ({
    x: (ix0 + c) * step,
    y: (iy0 + r) * step,
    gx: ix0 + c,
    gy: iy0 + r,
  });

  const peaks = spots(grid, (c, r) => (ridge[r * cols + c] > 0.4 ? around(grid, c, r, (i) => ridge[i]) : 0), PEAKS, 12);
  for (const spot of peaks) {
    const top = summitNear(grid, spot.c, spot.r, 4);
    const at = place(top.c, top.r);
    out.push({ kind: "peak", x: at.x, y: at.y, name: peakName(seed, at.gx, at.gy, taken) });
  }

  const ranges = regions(grid, (i) => height[i] > 0 && ridge[i] > 0.45)
    .filter((cells) => cells.length >= RANGE_CELLS)
    .sort((a, b) => b.length - a.length || a[0] - b[0])
    .slice(0, RANGES);
  for (const cells of ranges) {
    const mid = centreOf(grid, cells);
    const at = place(mid.c, mid.r);
    out.push({ kind: "range", x: at.x, y: at.y, name: rangeName(seed, at.gx, at.gy, taken) });
  }

  const woods = spots(grid, (c, r) => (cover[r * cols + c] > 0 ? around(grid, c, r, (i) => (cover[i] > 0 ? 1 : 0)) : 0), WOODS, 10);
  for (const spot of woods) {
    if (spot.value <= 34) continue;
    const at = place(spot.c, spot.r);
    out.push({ kind: "wood", x: at.x, y: at.y, name: woodName(seed, at.gx, at.gy, taken) });
  }

  // The widest ocean that has land about it: a sea, a gulf or a sound, not the open ocean at the sheet's corner, and
  // never a lake inside the land (a name has no room on one).
  const ocean = oceanOf(grid);
  const seas = spots(
    grid,
    (c, r) => {
      const away = ocean[r * cols + c] === 0 ? 0 : Math.min(shore[r * cols + c], SEA_REACH);
      return away < SEA_LEAST ? 0 : away + SEA_LAND * landShare(grid, c, r);
    },
    SEAS,
    17,
  );
  for (const spot of seas) {
    const at = place(spot.c, spot.r);
    out.push({ kind: "sea", x: at.x, y: at.y, name: seaName(seed, at.gx, at.gy, taken) });
  }

  const sands = regions(grid, (i) => height[i] > 0 && biome[i] === BIOME_INDEX.sand)
    .filter((cells) => cells.length >= DESERT_CELLS)
    .sort((a, b) => b.length - a.length || a[0] - b[0])
    .slice(0, DESERTS);
  for (const cells of sands) {
    const mid = centreOf(grid, cells);
    const at = place(mid.c, mid.r);
    out.push({ kind: "desert", x: at.x, y: at.y, name: desertName(seed, at.gx, at.gy, taken) });
  }
  return out;
}
