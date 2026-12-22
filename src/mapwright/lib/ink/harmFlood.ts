/*
 * The flood of a town (#1456 M3b): for each place, the metres the water must rise above its own bank to cover it,
 * found cheapest first from the water. A town with no water near floods from the hollows of its ground instead.
 * Only the ground and the water are read, so one field serves every step and year.
 */
import { boxOf } from "@/mapwright/lib/ink/harmFire";
import { between, neighbours, nodeX, nodeY, spread, waterNodes, windowOf } from "@/mapwright/lib/ink/harmGrid";
import type { TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres round the houses that water is looked for; with none in it the town floods from its hollows. */
const REACH = 300;
/** Metres the water loses for each metre it runs from where it rose. */
const SLOPE = 0.004;

export interface FloodRise {
  /** The rise, in metres above the bank, that would cover a place; Infinity where it is not followed. */
  riseAt(x: number, y: number): number;
  /** No water near: the flood pools in hollows, and holds lower. */
  pools: boolean;
}

export function floodRise(model: TownModel, houses: readonly Point[]): FloodRise {
  if (!houses.length) return { riseAt: () => Infinity, pools: false };
  const grid = model.ground.height;
  const lat = windowOf(grid, boxOf(houses, REACH));
  const size = lat.cols * lat.rows;
  const height = (i: number) =>
    grid.values[Math.round((nodeY(lat, i) - grid.y0) / grid.step) * grid.cols + Math.round((nodeX(lat, i) - grid.x0) / grid.step)];
  const wet = waterNodes(model, lat);
  const pools = !wet.includes(1);
  const rise = new Float64Array(size).fill(Infinity);
  const base = new Float64Array(size);
  const seeds: number[] = [];
  for (let i = 0; i < size; i++) {
    if (wet[i]) {
      rise[i] = 0;
      let bank = Infinity;
      neighbours(lat, i, (to) => {
        if (!wet[to]) bank = Math.min(bank, height(to));
      });
      if (bank === Infinity) continue;
      base[i] = bank;
      seeds.push(i);
    } else if (pools) {
      // A hollow is lower than all round it; of two nodes level with each other the first counts as the lower.
      let hollow = true;
      neighbours(lat, i, (to) => {
        if (height(to) < height(i) || (height(to) === height(i) && to < i)) hollow = false;
      });
      if (!hollow) continue;
      rise[i] = 0;
      base[i] = height(i);
      seeds.push(i);
    }
  }
  spread(
    lat,
    rise,
    seeds,
    (from, to, length) => Math.max(rise[from] + length * SLOPE, height(to) - base[from]),
    (from, to) => (base[to] = base[from]),
  );
  return { riseAt: (x, y) => between(lat, rise, x, y) ?? Infinity, pools };
}
