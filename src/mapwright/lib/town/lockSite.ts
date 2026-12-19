/*
 * What the town needs to know of a lock to be sited round it (#1456): the date of its first house and where a
 * road would come in. The locked content is fixed; the town is the one that moves (settlement.ts, arterials.ts).
 */
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import type { Building, Road, TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** The born date of the lock's first house, or null for a lock with no house (nothing the town need come to). */
export function lockBorn(lock: TownLock): number | null {
  const born = lock.buildings.reduce((least, b) => Math.min(least, b.born), Infinity);
  return Number.isFinite(born) ? born : null;
}

/**
 * Where a road to the lock ends: the lock's own road vertex nearest `toward`, which is dry ground a street
 * already stands on; the middle of the ring when the lock holds no road.
 */
export function lockDoor(lock: TownLock, toward: Point, middle: Point): Point {
  let best: Point | null = null;
  let least = Infinity;
  for (const road of lock.roads) {
    for (const p of road.points) {
      const d = (p[0] - toward[0]) * (p[0] - toward[0]) + (p[1] - toward[1]) * (p[1] - toward[1]);
      if (d < least) {
        least = d;
        best = p;
      }
    }
  }
  return best ?? middle;
}

/** A lock is part of the town when its ring is this near a house of the town round it, by the first house's date. */
const BUILT_GAP = 80;
/** ...as of this long after that date on the born clock. */
const BUILT_AFTER = 0.05;
/** Street ends this close are one junction. */
const JOINED_WITHIN = 8;
/** The share of a lock's street, by length, that must be one piece with the centre's. */
const JOINED_SHARE = 0.98;

const gap = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

/**
 * The locks that stand alone in the finished town: no house of the town beside them when their first house is
 * built, or their streets not one piece with the centre's. A lock just taken is part of the town it came from
 * and is never listed, so only a town that has to be sited again round its locks is (generate.ts).
 */
export function strandedLocks(input: {
  locks: readonly TownLock[];
  roads: readonly Pick<Road, "points">[];
  buildings: readonly Building[];
  centre: Point;
}): TownLock[] {
  const { locks, roads, buildings, centre } = input;
  if (locks.length === 0) return [];
  const own = new Set(locks.flatMap((lock) => lock.buildings.map((b) => b.id)));

  // The roads as one graph: ends within JOINED_WITHIN of each other are one junction.
  const cell = (p: Point) => `${Math.floor(p[0] / JOINED_WITHIN)},${Math.floor(p[1] / JOINED_WITHIN)}`;
  const nodes: Point[] = [];
  const at = new Map<string, number[]>();
  const parent: number[] = [];
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const node = (p: Point): number => {
    const [cx, cy] = [Math.floor(p[0] / JOINED_WITHIN), Math.floor(p[1] / JOINED_WITHIN)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of at.get(`${cx + dx},${cy + dy}`) ?? []) if (gap(nodes[i], p) <= JOINED_WITHIN) return i;
      }
    }
    nodes.push(p);
    parent.push(nodes.length - 1);
    at.set(cell(p), [...(at.get(cell(p)) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  const segments: { a: number; b: number; middle: Point; length: number }[] = [];
  for (const road of roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [p, q] = [road.points[i], road.points[i + 1]];
      segments.push({ a: node(p), b: node(q), middle: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], length: gap(p, q) });
    }
  }
  for (const s of segments) parent[find(s.a)] = find(s.b);
  let hub = -1;
  let nearest = Infinity;
  nodes.forEach((p, i) => {
    if (gap(p, centre) < nearest) {
      nearest = gap(p, centre);
      hub = i;
    }
  });

  const houses = buildings.filter((b) => !own.has(b.id)).map((b) => ({ at: ringCentroid(b.parts[0].ring), born: b.born }));
  return locks.filter((lock) => {
    const born = lockBorn(lock);
    if (born === null || lock.ring.length === 0) return false;
    const around = [...lock.ring, ringCentroid(lock.ring)];
    const beside = houses.some((h) => h.born <= born + BUILT_AFTER && around.some((p) => gap(p, h.at) <= BUILT_GAP));
    const inside = segments.filter((s) => pointInRing(lock.ring, s.middle[0], s.middle[1]));
    const total = inside.reduce((sum, s) => sum + s.length, 0);
    const joined = inside.filter((s) => hub >= 0 && find(s.a) === find(hub)).reduce((sum, s) => sum + s.length, 0);
    return !beside || (total > 0 && joined < JOINED_SHARE * total);
  });
}
