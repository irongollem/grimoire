/*
 * The seam where the baseline's houses meet the painted run's (#1456, baseline.ts): the two grounds grew their
 * houses without knowing of each other, so on the seam one can stand on the other, and a street of one ground
 * can run through a house of the other. Whatever collides is dropped, the baseline's house first, with its lot.
 */
import { segmentHit } from "@/mapwright/lib/town/geom";
import type { RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

const CELL = 40;
/** Neighbouring terraced houses may share a wall: each footprint is drawn in by this much a side before the test (the generator lets two boxes overlap by 0.5 m, so a little over half of it a side). */
const PAIR_IN = 0.26;
/** A street has no terraced-wall allowance: a house it touches at all is dropped. */
const ROAD_IN = 0.01;

interface Foot {
  id: string;
  ring: Point[];
  box: [number, number, number, number];
}

function shrink(ring: readonly Point[], inset: number): Point[] {
  const mx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const my = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  // Every side moves in by `inset` metres: the ring is scaled by what is left of its nearest side's distance from the middle.
  let near = Infinity;
  ring.forEach(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    const len = Math.sqrt((nx - x) * (nx - x) + (ny - y) * (ny - y)) || 1;
    near = Math.min(near, Math.abs((nx - x) * (my - y) - (ny - y) * (mx - x)) / len);
  });
  const k = near > inset ? 1 - inset / near : 0;
  return ring.map(([x, y]): Point => [mx + (x - mx) * k, my + (y - my) * k]);
}

function inside(ring: readonly Point[], [x, y]: Point): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const sides = (ring: readonly Point[]) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const);
const cuts = (p: Point, q: Point, ring: readonly Point[]) => sides(ring).some(([a, b]) => segmentHit(p, q, a, b) !== null);

function ringsOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  return a.some((p) => inside(b, p)) || b.some((p) => inside(a, p)) || sides(a).some(([p, q]) => cuts(p, q, b));
}

function feet(buildings: readonly RawBuilding[], inset: number): Foot[] {
  return buildings.flatMap((b) =>
    b.parts.map((part) => {
      const ring = shrink(part.ring, inset);
      const xs = ring.map((p) => p[0]);
      const ys = ring.map((p) => p[1]);
      return { id: b.id, ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as Foot["box"] };
    }),
  );
}

function gridOf(list: readonly Foot[]): Map<string, Foot[]> {
  const cells = new Map<string, Foot[]>();
  for (const foot of list) {
    for (const key of cellsOf(foot.box)) cells.set(key, [...(cells.get(key) ?? []), foot]);
  }
  return cells;
}

function* cellsOf([x0, y0, x1, y1]: Foot["box"]): Generator<string> {
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) yield `${cx},${cy}`;
  }
}

/** The houses and lots left once the baseline's houses that stand on a painted one are gone, and every house a street runs through. */
export function clearSeam(
  woven: { lots: RawLot[]; buildings: RawBuilding[]; fromPainted: ReadonlySet<string> },
  roads: readonly RawRoad[],
): { lots: RawLot[]; buildings: RawBuilding[]; fromPainted: ReadonlySet<string> } {
  const dropped = new Set<string>();
  const all = feet(woven.buildings, PAIR_IN);
  const theirs = all.filter((foot) => !woven.fromPainted.has(foot.id));
  const baseline = gridOf(theirs);
  for (const foot of all) {
    if (!woven.fromPainted.has(foot.id)) continue;
    for (const key of cellsOf(foot.box)) {
      for (const other of baseline.get(key) ?? []) {
        if (!dropped.has(other.id) && ringsOverlap(foot.ring, other.ring)) dropped.add(other.id);
      }
    }
  }

  const standing = gridOf(feet(woven.buildings, ROAD_IN).filter((foot) => !dropped.has(foot.id)));
  for (const road of roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [p, q] = [road.points[i], road.points[i + 1]];
      const box: Foot["box"] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
      for (const key of cellsOf(box)) {
        for (const foot of standing.get(key) ?? []) {
          if (!dropped.has(foot.id) && (inside(foot.ring, p) || inside(foot.ring, q) || cuts(p, q, foot.ring))) dropped.add(foot.id);
        }
      }
    }
  }
  if (dropped.size === 0) return woven;
  const buildings = woven.buildings.filter((b) => !dropped.has(b.id));
  const lotIds = new Set(buildings.map((b) => b.lot));
  const gone = new Set(woven.buildings.filter((b) => dropped.has(b.id)).map((b) => b.lot));
  return {
    buildings,
    lots: woven.lots.filter((lot) => !gone.has(lot.id) || lotIds.has(lot.id)),
    fromPainted: woven.fromPainted,
  };
}
