/*
 * The fire of a town (#1456 M3b): the time it takes to reach each place, cheapest first from one seat. Houses
 * carry it, open ground slows it, and water, avenues, market squares and stone walls hold it back. Lanes are no
 * barrier. Read from the model and fixed seeds only, never the recipe's seed, so a reroll moves the fire only
 * where the town itself changed.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { between, neighbours, nodeAt, nodeX, nodeY, spread, traceLine, waterNodes, windowOf } from "@/mapwright/lib/ink/harmGrid";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import { pointInRing } from "@/mapwright/lib/town/geom";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import type { TownModel } from "@/mapwright/public/town";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f19e;
const IGNITE = stage("ink.harm.ignite");
const PATCH = stage("ink.harm.patch");

/** Metres beyond the outermost house that the fire is followed. */
const MARGIN = 100;
/** What a metre costs where no house feeds the fire. */
const OPEN = 3.5;
/** What entering a node of each barrier costs, in metres of burning houses. */
const BARRIER = { water: 900, wall: 320, avenue: 260, square: 200, street: 40 } as const;
/** Above this many houses a second fire starts, no nearer the first than `APART`. */
const BIG_TOWN = 2500;
const APART = 200;

export interface FireTimes {
  /** How long the fire takes to reach a place, in metres of burning houses; Infinity where it is not followed. */
  timeAt(x: number, y: number): number;
}

export const boxOf = (points: readonly Point[], margin: number): Rect => {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) {
    box.x0 = Math.min(box.x0, x - margin);
    box.y0 = Math.min(box.y0, y - margin);
    box.x1 = Math.max(box.x1, x + margin);
    box.y1 = Math.max(box.y1, y + margin);
  }
  return box;
};

/**
 * `houses` are the houses standing at `t`, by their middles. A painted burn (`painted`, over the box `reach`)
 * is where the fire starts when there is one.
 */
export function fireTimes(model: TownModel, t: number, houses: readonly Point[], painted?: (x: number, y: number) => boolean, reach: readonly Point[] = []): FireTimes {
  if (!houses.length) return { timeAt: () => Infinity };
  const lat = windowOf(model.ground.height, boxOf([...houses, ...reach], MARGIN));
  const size = lat.cols * lat.rows;
  const fuel = new Uint16Array(size);
  for (const [x, y] of houses) {
    const i = nodeAt(lat, x, y);
    if (i >= 0) fuel[i]++;
  }
  // One node pays for one barrier, the dearest on it.
  const toll = new Float64Array(size);
  const apart = new Uint8Array(size);
  const file = (i: number, cost: number) => {
    toll[i] = Math.max(toll[i], cost);
    if (cost > BARRIER.street) apart[i] = 1;
  };
  waterNodes(model, lat).forEach((wet, i) => wet && file(i, BARRIER.water));
  for (const road of model.roads) {
    for (const run of roadRunsAt(road, t)) {
      const cost = run.roadClass === "avenue" ? BARRIER.avenue : run.roadClass === "street" ? BARRIER.street : 0;
      if (cost) traceLine(lat, run.points, (i) => file(i, cost));
    }
  }
  for (const wall of model.walls) {
    if (wall.kind !== "stone" || wall.born > t) continue;
    for (const run of wall.runs) traceLine(lat, run, (i) => file(i, BARRIER.wall));
  }
  for (const square of model.squares) {
    const stageNow = square.stages.filter((s) => s.born <= t).slice(-1)[0];
    if (stageNow?.kind !== "market") continue;
    for (let i = 0; i < size; i++) if (pointInRing(stageNow.ring, nodeX(lat, i), nodeY(lat, i))) file(i, BARRIER.square);
  }

  const metre = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    metre[i] = (fuel[i] ? 1 : OPEN) * (0.7 + 0.6 * valueNoise2(FIXED, PATCH, nodeX(lat, i) / 90, nodeY(lat, i) / 90));
  }
  const cost = new Float64Array(size).fill(Infinity);
  const seats: number[] = [];
  if (painted) for (let i = 0; i < size; i++) if (painted(nodeX(lat, i), nodeY(lat, i))) seats.push(i);
  if (!seats.length) seats.push(...seatsOf(lat, fuel, houses.length));
  for (const i of seats) cost[i] = 0;
  spread(lat, cost, seats, (from, to, length) => cost[from] + length * metre[to] + toll[to]);
  return { timeAt: (x, y) => between(lat, cost, x, y, apart) ?? Infinity };
}

/** Where an unpainted fire starts: a node among the thickest of the houses, picked by its own place in the world. */
function seatsOf(lat: ReturnType<typeof windowOf>, fuel: Uint16Array, houses: number): number[] {
  const around = new Float64Array(fuel.length);
  let densest = 0;
  for (let i = 0; i < fuel.length; i++) {
    let sum = fuel[i];
    neighbours(lat, i, (to) => (sum += fuel[to]));
    around[i] = sum;
    densest = Math.max(densest, sum);
  }
  const roll = (i: number) => rand01(FIXED, IGNITE, Math.round(nodeX(lat, i) / lat.step), Math.round(nodeY(lat, i) / lat.step));
  const dense = [...around.keys()].filter((i) => around[i] >= 0.6 * densest).sort((a, b) => roll(a) - roll(b) || a - b);
  const [first] = dense;
  if (houses <= BIG_TOWN) return [first];
  const second = dense.find((i) => {
    const dx = nodeX(lat, i) - nodeX(lat, first);
    const dy = nodeY(lat, i) - nodeY(lat, first);
    return dx * dx + dy * dy >= APART * APART;
  });
  return second === undefined ? [first] : [first, second];
}
