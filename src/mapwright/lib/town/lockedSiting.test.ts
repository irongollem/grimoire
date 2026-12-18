/*
 * A lock stays part of the town (#1456 item 12). A Reroll keeps a locked quarter exactly where it was, and
 * the town is sited again; the town has to be sited round the lock, not beside it. At every population from the
 * lock's own date up, the lock lies in the town's built ground and a street joins it to the centre.
 *
 * Definitions, so the test is not read looser than it is:
 *  - built ground at a moment: the convex hull of the houses drawn then that are not the lock's own, and the lock
 *    stands within BUILT_GAP metres of one of them. A lock alone in a field fails the second half; a lock on the
 *    far side of a river with the town's houses between fails neither, which is what the hull is for.
 *  - joined: the roads drawn at that moment (townAt, so the served rule applies), their ends merged within
 *    MERGE metres or where an end lies on another road, form one piece that holds both the road nearest the
 *    centre and four fifths of the drawn street, by length, whose middle is inside the lock's ring
 */
import { describe, expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { generateTown } from "@/mapwright/lib/town/generate";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { bornForPopulation, MAX_BORN } from "@/mapwright/lib/town/params";
import { populationAt, townAt } from "@/mapwright/lib/town/view";
import { NEVER, type TownLock, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const BUILT_GAP = 60;
/** Ends this close count as one junction: a source town can leave a 7 m stretch undrawn inside a block. */
const MERGE = 8;
/** 'Joined' is nearly all of the lock's drawn street, not every metre of it. */
const JOINED_SHARE = 0.8;

const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
  seed: 7,
  strokes: [],
  pins: [],
  population: 2800,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
  ...over,
});

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Convex hull, counter-clockwise (monotone chain). */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** The lock's source: the lasting block, with houses, whose first house is nearest to the souls given. */
function blockAround(source: TownModel, souls: number): string {
  const target = bornForPopulation(souls);
  let best: { id: string; off: number } | null = null;
  for (const block of source.blocks) {
    if (block.gone < NEVER) continue;
    const houses = source.buildings.filter((b) => pointInRing(block.ring, ...ringCentroid(b.parts[0].ring)));
    if (houses.length < 4) continue;
    const off = Math.abs(Math.min(...houses.map((h) => h.born)) - target);
    if (!best || off < best.off) best = { id: block.id, off };
  }
  if (!best) throw new Error("no block to lock");
  return best.id;
}

interface Audit {
  souls: number;
  /** Metres from the lock's ring to the nearest house of the town outside it. */
  gap: number;
  inHull: boolean;
  /** Metres from the lock's middle to the centre. */
  away: number;
  joined: boolean;
  /** The share of the lock's drawn street, by length, that is one piece with the centre's. */
  share: number;
  drawn: number;
}

function audit(model: TownModel, lock: TownLock, t: number): Audit {
  const now = townAt(model, t);
  const outside = now.buildings.filter((b) => !pointInRing(lock.ring, ...ringCentroid(b.parts[0].ring)));
  const middles = outside.map((b) => ringCentroid(b.parts[0].ring));
  const around = [...lock.ring, ringCentroid(lock.ring)];
  let gap = Infinity;
  for (const m of middles) for (const p of around) gap = Math.min(gap, dist(p, m));
  const inHull = middles.length >= 3 && pointInRing(hull(middles), ...ringCentroid(lock.ring));

  // Roads drawn: merge their ends, then ask whether the lock's stretches share a piece with the centre.
  const segments = now.roads.flatMap((road) => road.points.slice(1).map((b, i) => [road.points[i], b] as [Point, Point]));
  const parent = segments.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i: number, j: number) => void (parent[find(i)] = find(j));
  const cell = new Map<string, number[]>();
  const key = (p: Point) => `${Math.round(p[0] / MERGE)},${Math.round(p[1] / MERGE)}`;
  segments.forEach((s, i) => {
    for (const p of s) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const near = cell.get(`${Math.round(p[0] / MERGE) + dx},${Math.round(p[1] / MERGE) + dy}`) ?? [];
          for (const j of near) if (segments[j].some((q) => dist(q, p) <= MERGE)) join(i, j);
        }
      }
    }
    for (const p of s) cell.set(key(p), [...(cell.get(key(p)) ?? []), i]);
  });
  // An end that lies on the side of another road joins it too.
  segments.forEach(([a, b], i) => {
    segments.forEach(([c, d], j) => {
      if (i === j || find(i) === find(j)) return;
      if ([a, b].some(([x, y]) => nearestOnSegment(c, d, x, y).distance <= 0.5)) join(i, j);
    });
  });
  let centre = -1;
  let best = Infinity;
  segments.forEach(([a, b], i) => {
    const d = nearestOnSegment(a, b, model.centre[0], model.centre[1]).distance;
    if (d < best) {
      best = d;
      centre = i;
    }
  });
  const mine = segments.flatMap(([a, b], i) =>
    pointInRing(lock.ring, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) ? [i] : [],
  );
  const length = (list: number[]) => list.reduce((sum, i) => sum + dist(segments[i][0], segments[i][1]), 0);
  const share = centre >= 0 && mine.length > 0 ? length(mine.filter((i) => find(i) === find(centre))) / length(mine) : 0;
  const joined = share >= JOINED_SHARE;
  return { souls: populationAt(model, t), gap, inHull, away: dist(ringCentroid(lock.ring), model.centre), joined, share: Math.round(share * 100) / 100, drawn: mine.length };
}

const MOMENTS = [1.5, 3, Infinity];

/** The lock's own date as souls, in the model it came from. */
function lockSouls(source: TownModel, lock: TownLock): number {
  return populationAt(source, Math.min(...lock.buildings.map((b) => b.born)));
}

const SEEDS = [3, 5, 8, 12, 17, 21];

describe("a lock stays part of the town it is carried into", { timeout: 600_000 }, () => {
  // The lock is taken from seed A's town and carried into seed A+1000's, and into seed A's own with a sea.
  const cases = SEEDS.flatMap((seed, n) => {
    const souls = n % 2 === 0 ? 2800 : 20000;
    return [
      { name: `seed ${seed} lock of ${souls} souls, into seed ${seed + 1000}`, seed, souls, into: { seed: seed + 1000 } },
      { name: `seed ${seed} lock of ${souls} souls, into its own land with a sea at 300 m`, seed, souls, into: { land: { sea: { bearing: 0, distance: 300 } } } },
    ];
  });

  it.each(cases)("$name", ({ seed, souls, into }) => {
    // Bug: a Reroll that sites the new town across the river from the lock, leaving the locked quarter alone in
    // the fields with no street to it, or a street the served rule never draws.
    const source = generateTown(recipe({ seed }));
    const lock = lockBlock(source, blockAround(source, souls));
    const model = generateTown(recipe({ seed, ...into, locks: [lock] }));
    const first = lockSouls(source, lock);
    const unfit = (town: TownModel) =>
      MOMENTS.map((factor) => audit(town, lock, Math.min(bornForPopulation(first * factor), MAX_BORN))).filter(
        (a) => !(a.gap <= BUILT_GAP && a.inHull && a.joined),
      );
    // The control: the town the lock was taken from passes the same audit, so it is not asking for the impossible.
    expect({ lockSouls: first, controlBad: unfit(source) }).toEqual({ lockSouls: first, controlBad: [] });
    expect({ lockSouls: first, bad: unfit(model) }).toEqual({ lockSouls: first, bad: [] });
  });
});
