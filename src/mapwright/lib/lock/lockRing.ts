/*
 * The ring a DM draws to lock a part of the map (#1456): the drawn line made into a ring, and the lock taken
 * from the town inside it. The holding itself is lib/town/locks.ts.
 */
import { nearestOnPolyline, simplifyLine } from "@/mapwright/lib/polyline";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import type { TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** How a drawn line becomes a stored ring: the numbers differ with the size of the map. */
export interface RingRule {
  /** Metres the stored ring may stray from the line drawn. */
  tolerance: number;
  /** Square metres: a smaller ring is a slip of the finger. */
  minArea: number;
  maxCorners: number;
  /** Steps to a metre that a stored corner is rounded to: 10 is tenths, 1 whole metres. */
  round: number;
}

/**
 * A town's ring: far fewer corners than a stored one may have (`lockShape.ts`), since the generator walks them for
 * everything it holds, and no smaller than a house.
 */
export const TOWN_RING: RingRule = { tolerance: 4, minArea: 400, maxCorners: 200, round: 10 };

/** A land's ring, which holds a stretch of border: its corners fit `MAX_HOLD_CORNERS`. */
export const LAND_RING: RingRule = { tolerance: 800, minArea: 25_000_000, maxCorners: 64, round: 1 };

function areaOf(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    twice += ax * by - bx * ay;
  }
  return Math.abs(twice) / 2;
}

/** The ring a drawn line closes into, or null when it encloses too little. */
export function ringFrom(drawn: readonly Point[], rule: RingRule = TOWN_RING): Point[] | null {
  let { tolerance } = rule;
  let ring = simplifyLine(drawn, tolerance);
  while (ring.length > rule.maxCorners) {
    tolerance *= 2;
    ring = simplifyLine(drawn, tolerance);
  }
  ring = ring.map(([x, y]) => [Math.round(x * rule.round) / rule.round, Math.round(y * rule.round) / rule.round]);
  return ring.length >= 3 && areaOf(ring) >= rule.minArea ? ring : null;
}

/** Whether two rings share ground: a corner of one inside the other, or two sides crossing. */
export function ringsOverlap(one: readonly Point[], two: readonly Point[]): boolean {
  if (one.some(([x, y]) => pointInRing(two, x, y)) || two.some(([x, y]) => pointInRing(one, x, y))) return true;
  return one.some((a, i) =>
    two.some((c, j) => segmentHit(a, one[(i + 1) % one.length], c, two[(j + 1) % two.length]) !== null),
  );
}

/** The lock a point falls in, or near the edge of by `slop` metres. */
export function lockAt<T extends { ring: readonly Point[] }>(locks: readonly T[], x: number, y: number, slop: number): T | null {
  for (let i = locks.length - 1; i >= 0; i--) {
    const { ring } = locks[i];
    if (pointInRing(ring, x, y) || nearestOnPolyline([...ring, ring[0]], x, y).distance <= slop) return locks[i];
  }
  return null;
}

/** Nothing stands in the ring at any date, so there is nothing a lock would hold. */
export function isEmptyLock(lock: TownLock): boolean {
  return [lock.roads, lock.lots, lock.buildings, lock.landmarks, lock.squares, lock.trees, lock.walls].every(
    (held) => held.length === 0,
  );
}
