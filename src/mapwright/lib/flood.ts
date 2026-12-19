/*
 * Cheapest-first spreading over a finite lattice from many seeds at once (#1456), 8 neighbours. What a step
 * costs is the caller's: a priority flood for drainage is max(height[to], cost + epsilon), realm borders are
 * cost + step. Ties are settled by (cost, index), so the result does not depend on the order of the seeds.
 */
import { Heap } from "@/mapwright/lib/heap";

export interface FloodSeed {
  /** Row-major: r * cols + c, as in a TerrainWindow. */
  index: number;
  cost: number;
  /** Carried to every cell reached from this seed; 0 when absent. */
  label?: number;
}

export interface FloodRequest {
  cols: number;
  rows: number;
  seeds: readonly FloodSeed[];
  /** The cost at `to` when reached from `from`, itself at `cost`. Infinity blocks; below `cost` counts as `cost`. */
  relax: (cost: number, from: number, to: number) => number;
  /** False to spread to the four neighbours only (default true: all eight). */
  diagonals?: boolean;
}

export interface FloodResult {
  /** Infinity where unreached. */
  cost: Float64Array;
  /** The cell each was reached from; -1 for seeds and unreached cells. */
  from: Int32Array;
  /** -1 where unreached. */
  label: Int32Array;
  /** The reached cells in the order finalised, so a parent always comes before its children. */
  order: Int32Array;
}

interface Entry {
  cost: number;
  index: number;
}

export function flood({ cols, rows, seeds, relax, diagonals = true }: FloodRequest): FloodResult {
  const size = cols * rows;
  const cost = new Float64Array(size).fill(Infinity);
  const from = new Int32Array(size).fill(-1);
  const label = new Int32Array(size).fill(-1);
  const order = new Int32Array(size);
  const done = new Uint8Array(size);
  const heap = new Heap<Entry>((a, b) => (a.cost !== b.cost ? a.cost < b.cost : a.index < b.index));

  for (const seed of seeds) {
    const { index } = seed;
    if (!Number.isInteger(index) || index < 0 || index >= size) {
      throw new Error(`Flood seed ${index} is not a cell of a ${cols} by ${rows} lattice.`);
    }
    if (!Number.isFinite(seed.cost)) throw new Error(`Flood seed ${index} needs a finite cost.`);
    const tag = seed.label ?? 0;
    // Two seeds on one cell: the cheaper, then the lower label.
    if (seed.cost > cost[index] || (seed.cost === cost[index] && tag >= label[index])) continue;
    cost[index] = seed.cost;
    label[index] = tag;
    heap.push({ cost: seed.cost, index });
  }

  let reached = 0;
  for (let entry = heap.pop(); entry; entry = heap.pop()) {
    const at = entry.index;
    // A cell is pushed again each time it gets cheaper; only its first pop counts.
    if (done[at]) continue;
    done[at] = 1;
    order[reached++] = at;

    const c = at % cols;
    const r = (at - c) / cols;
    for (let nr = Math.max(0, r - 1); nr <= Math.min(rows - 1, r + 1); nr++) {
      for (let nc = Math.max(0, c - 1); nc <= Math.min(cols - 1, c + 1); nc++) {
        const to = nr * cols + nc;
        if (done[to]) continue;
        if (!diagonals && nr !== r && nc !== c) continue;
        const next = Math.max(cost[at], relax(cost[at], at, to));
        // False for NaN and Infinity, so both block.
        if (!(next < cost[to])) continue;
        cost[to] = next;
        from[to] = at;
        label[to] = label[at];
        heap.push({ cost: next, index: to });
      }
    }
  }

  return { cost, from, label, order: order.slice(0, reached) };
}
