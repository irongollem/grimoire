/*
 * The ring a DM draws to lock a part of the map (#1456): the drawn line made into a ring, and the lock taken
 * from the town inside it. The holding itself is lib/town/locks.ts.
 */
import { nearestOnPolyline, simplifyLine } from "@/mapwright/lib/polyline";
import { pointInRing, segmentHit } from "@/mapwright/lib/town/geom";
import { lockBlock } from "@/mapwright/lib/town/locks";
import { NEVER, type TownLock, type TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres the stored ring may stray from the line drawn. */
const TOLERANCE = 4;
/** Far fewer corners than a stored ring may have (`lockShape.ts`); the generator walks them for everything it holds. */
const MAX_CORNERS = 200;
/** Square metres: a smaller ring is a slip of the finger, and holds less than one house. */
const MIN_AREA = 400;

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
export function ringFrom(drawn: readonly Point[]): Point[] | null {
  let tolerance = TOLERANCE;
  let ring = simplifyLine(drawn, tolerance);
  while (ring.length > MAX_CORNERS) {
    tolerance *= 2;
    ring = simplifyLine(drawn, tolerance);
  }
  ring = ring.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  return ring.length >= 3 && areaOf(ring) >= MIN_AREA ? ring : null;
}

/** Whether two rings share ground: a corner of one inside the other, or two sides crossing. */
export function ringsOverlap(one: readonly Point[], two: readonly Point[]): boolean {
  if (one.some(([x, y]) => pointInRing(two, x, y)) || two.some(([x, y]) => pointInRing(one, x, y))) return true;
  return one.some((a, i) =>
    two.some((c, j) => segmentHit(a, one[(i + 1) % one.length], c, two[(j + 1) % two.length]) !== null),
  );
}

/** The lock a point falls in, or near the edge of by `slop` metres. */
export function lockAt(locks: readonly TownLock[], x: number, y: number, slop: number): TownLock | null {
  for (let i = locks.length - 1; i >= 0; i--) {
    const { ring } = locks[i];
    if (pointInRing(ring, x, y) || nearestOnPolyline([...ring, ring[0]], x, y).distance <= slop) return locks[i];
  }
  return null;
}

/** Everything the town has inside the ring, as a lock. `lockBlock` holds a block's ring; a drawn one stands in. */
export function lockRing(model: TownModel, id: string, ring: Point[]): TownLock {
  const drawn = { id, ring, born: 0, gone: NEVER, parent: null, ward: null, locked: false };
  return lockBlock({ ...model, blocks: [drawn] }, id);
}

/** Nothing stands in the ring at any date, so there is nothing a lock would hold. */
export function isEmptyLock(lock: TownLock): boolean {
  return [lock.roads, lock.lots, lock.buildings, lock.landmarks, lock.squares, lock.trees, lock.walls].every(
    (held) => held.length === 0,
  );
}
