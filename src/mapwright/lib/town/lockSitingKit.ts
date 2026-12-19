/*
 * What the locked-siting tests share (#1456): the audit of whether a lock lies in its town's built ground and a
 * street joins it to the centre.
 */

import { expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { bornForPopulation, MAX_BORN } from "@/mapwright/lib/town/params";
import { blockAround } from "@/mapwright/lib/town/strokeKit";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { populationAt, townAt } from "@/mapwright/lib/town/view";
import type { TownLock, TownModel, TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export const BUILT_GAP = 60;

/** Ends this close count as one junction: a source town can leave a 7 m stretch undrawn inside a block. */
const MERGE = 8;

/** 'Joined' is nearly all of the lock's drawn street: the one 8 m merge covers a source town's undrawn stretch. */
const JOINED_SHARE = 0.98;

export const recipe = (over: Partial<TownRecipe> = {}): TownRecipe => ({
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

const dist = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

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

export function audit(model: TownModel, lock: TownLock, t: number): Audit {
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

export const MOMENTS = [1.5, 3, Infinity];

/** The lock's own date as souls, in the model it came from. */
export function lockSouls(source: TownModel, lock: TownLock): number {
  return populationAt(source, Math.min(...lock.buildings.map((b) => b.born)));
}

/** The lock is taken from seed A's town and carried into another: seed A+1000's, or seed A's own with a sea. */
export interface CarriedCase {
  name: string;
  seed: number;
  souls: number;
  into: Partial<TownRecipe>;
}

export function carriedPromises(cases: CarriedCase[]) {
  it.each(cases)("$name", ({ seed, souls, into }) => {
    // Bug: a Reroll that sites the new town across the river from the lock, leaving the locked quarter alone in
    // the fields with no street to it, or a street the served rule never draws.
    const source = townFor(recipe({ seed }));
    const lock = lockBlock(source, blockAround(source, souls));
    const model = townFor(recipe({ seed, ...into, locks: [lock] }));
    const first = lockSouls(source, lock);
    const unfit = (town: TownModel) =>
      MOMENTS.map((factor) => audit(town, lock, Math.min(bornForPopulation(first * factor), MAX_BORN))).filter(
        (a) => !(a.gap <= BUILT_GAP && a.inHull && a.joined),
      );
    // The control: the town the lock was taken from passes the same audit, so it is not asking for the impossible.
    expect({ lockSouls: first, controlBad: unfit(source) }).toEqual({ lockSouls: first, controlBad: [] });
    expect({ lockSouls: first, bad: unfit(model) }).toEqual({ lockSouls: first, bad: [] });
  });
}
