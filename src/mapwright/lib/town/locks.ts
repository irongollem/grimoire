/*
 * Locked blocks (#1456): a snapshot of a block's geometry that holds whatever the sliders and the seed do, and
 * the form the generator reads it back in.
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { idAt } from "@/mapwright/lib/town/params";
import type { LockSet } from "@/mapwright/lib/town/stageTypes";
import type { Road, TownLock, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A road vertex this near the block's ring runs on it. */
const ON_RING = 0.5;

/** Models and locks are JSON by contract, and unlike structuredClone this also copies a reactive proxy. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const LOCKED = /@lock$/;

/** A locked block locked again keeps one suffix. */
function lockedId(id: string): string {
  return `${id.replace(LOCKED, "")}@lock`;
}

export function lockSet(locks: readonly TownLock[]): LockSet {
  const set: LockSet = { roads: [], rings: [], lots: [], buildings: [] };
  // Two neighbouring locks both keep the street between them; it goes in once.
  const seen = new Set<string>();
  for (const lock of [...locks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const { ring, roads, lots, buildings } = copy(lock);
    set.rings.push(ring);
    // A generated road can have a locked one's id (under another seed, or the same spoke routed round the lock).
    set.lots.push(...lots.map((lot) => ({ ...lot, road: lockedId(lot.road) })));
    set.buildings.push(...buildings);
    for (const road of roads) {
      const key = `${road.id} ${JSON.stringify(road.points)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // The way stays, so a locked stretch of a great road keeps that street's name.
      const way = road.id.replace(LOCKED, "");
      set.roads.push({ ...road, id: lockedId(road.id), way, raw: road.points.map(() => 0), stem: null });
    }
  }
  return set;
}

/** The stretches of a road that run on the ring or inside it, cut at its vertices. */
function stretches(road: Road, ring: readonly Point[]): TownLock["roads"] {
  const closed = [...ring, ring[0]];
  const within = (x: number, y: number) => pointInRing(ring, x, y) || nearestOnPolyline(closed, x, y).distance <= ON_RING;
  const { points, since } = road;
  // The midpoint too: two vertices on a ring can be joined by a segment that leaves it.
  const kept = points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    return within(ax, ay) && within(bx, by) && within((ax + bx) / 2, (ay + by) / 2);
  });
  const spans: [from: number, to: number][] = [];
  for (let i = 0; i < kept.length; i++) {
    if (!kept[i]) continue;
    const last = spans[spans.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else spans.push([i, i + 1]);
  }
  return spans.map(([from, to]) => {
    const cut = (values: number[]) => values.slice(from, to + 1);
    return {
      // A road that leaves and comes back gives several pieces, each needing an id of its own.
      id: spans.length === 1 ? road.id : idAt(`${road.id}~`, points[from][0], points[from][1]),
      kind: road.kind,
      points: points.slice(from, to + 1),
      since: [cut(since[0]), cut(since[1]), cut(since[2]), cut(since[3])],
    };
  });
}

export function lockBlock(model: TownModel, blockId: string): TownLock {
  const block = model.blocks.find((b) => b.id === blockId);
  if (!block) throw new Error(`lockBlock: no block ${blockId}`);
  const { ring } = block;
  const buildings = model.buildings.filter((b) => pointInRing(ring, ...ringCentroid(b.parts[0].ring)));
  const lotIds = new Set(buildings.map((b) => b.lot));
  return copy({
    id: blockId,
    ring,
    roads: model.roads.flatMap((road) => stretches(road, ring)),
    lots: model.lots.filter((lot) => lotIds.has(lot.id)),
    buildings,
  });
}
