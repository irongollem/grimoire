/*
 * The tools of the stroke-locality tests (#1456): recipes, a town cache, strokes placed from the middle of the
 * unpainted town, what differs beyond a stroke's reach, and the clashes a seam can leave. No assertions here.
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { CLIFF_TAIL } from "@/mapwright/lib/strokes";
import { generateTown } from "@/mapwright/lib/town/generate";
import { pointInRing, ringCentroid } from "@/mapwright/lib/town/geom";
import { bornForPopulation } from "@/mapwright/lib/town/params";
import { NEVER, TREE_KINDS, type TownLock, type TownModel, type TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

/** Past the brush by this, the town is the baseline's: reach is the radius plus the 100 m seam, and 20 m of slack. */
export const MARGIN = 120;

export const recipe = (seed: number, strokes: Stroke<TownStrokeKind>[] = [], locks: TownLock[] = []): TownRecipe => ({
  seed,
  strokes,
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks,
});

const made = new Map<string, TownModel>();
export function town(seed: number, strokes: Stroke<TownStrokeKind>[] = [], locks: TownLock[] = []): TownModel {
  const key = JSON.stringify([seed, strokes, locks.map((l) => l.id)]);
  const held = made.get(key) ?? generateTown(recipe(seed, strokes, locks));
  made.set(key, held);
  return held;
}

/** A stroke whose offsets are metres from the middle of the unpainted town of that seed. */
export function stroke(seed: number, kind: TownStrokeKind, radius: number, ...offsets: Point[]): Stroke<TownStrokeKind> {
  const [x, y] = town(seed).centre;
  return { id: `${kind}${offsets[0]}`, kind, radius, paths: [offsets.map(([dx, dy]): Point => [Math.round(x + dx), Math.round(y + dy)])] };
}

interface Thing {
  id: string;
  born: number;
  points: Point[];
  /** Metres past the reach the thing may still differ: a tree gives way to a house the paint's own run put in. */
  slack?: number;
  /** A thing with a body (a house, a lot, a field): compared whole, and only when all of it is beyond the reach. A line is compared point by point. */
  whole?: true;
  /** What else about the thing must hold beyond the reach: a lot's ward kind, the town's crossing. */
  tag?: string;
}

const TREE_SLACK = 40;
const FIELD_SLACK = 60;
function trees(model: TownModel, kind: (typeof TREE_KINDS)[number]): Thing[] {
  const all = model.outskirts.trees;
  const out: Thing[] = [];
  for (let i = 0; i < all.length; i += 6) {
    if (TREE_KINDS[all[i + 5]] !== kind) continue;
    const at: Point = [all[i], all[i + 1]];
    out.push({ id: `${at}`, born: kind === "orchard" ? all[i + 3] : 0, points: [at], slack: TREE_SLACK });
  }
  return out;
}

const LAYERS: Record<string, (model: TownModel) => Thing[]> = {
  // The town's own middle and its crossing: a stroke near the middle once moved the centre across the river (#1456).
  frame: (m) => [{ id: "centre", born: 0, points: [m.centre], whole: true, tag: JSON.stringify(m.crossing) }],
  ward: (m) => {
    const kinds = new Map(m.wards.map((w) => [w.id, w.kind]));
    return m.lots.map((l) => ({ id: l.id, born: l.born, points: l.ring, whole: true, tag: `${l.ward === null ? null : kinds.get(l.ward)}` }));
  },
  building: (m) => m.buildings.map((b) => ({ id: b.id, born: b.born, points: b.parts.flatMap((p) => p.ring), whole: true })),
  lot: (m) => m.lots.map((l) => ({ id: l.id, born: l.born, points: l.ring, whole: true })),
  // By vertex, not by id: a road the paint cuts in two goes on as two roads, and the far part is still the baseline's.
  road: (m) => m.roads.flatMap((r) => r.points.map((p) => ({ id: `${p}`, born: Math.min(...r.since[0]), points: [p] }))),
  landmark: (m) =>
    m.landmarks.map((l) => ({ id: l.id, born: l.stages[0].born, points: [l.at, ...l.stages.flatMap((s) => s.parts.flatMap((p) => p.ring))], whole: true })),
  square: (m) => m.squares.map((q) => ({ id: q.id, born: q.stages[0].born, points: q.stages.flatMap((s) => s.ring), whole: true })),
  wall: (m) => m.walls.map((w) => ({ id: w.id, born: w.born, points: w.runs.flat() })),
  // A field gives way to a lot the painted run put in: a lot's centre is inside the reach and its yard runs up to FIELD_SLACK past it.
  field: (m) => m.outskirts.fields.map((f) => ({ id: JSON.stringify(f.ring), born: f.born, points: f.ring, whole: true, slack: FIELD_SLACK })),
  wood: (m) => trees(m, "wood"),
  lone: (m) => trees(m, "lone"),
  orchard: (m) => trees(m, "orchard"),
};

/** The distance from a point to the nearest stroke, past which the town is the baseline's. */
const margin = (mark: Stroke) => (mark.kind === "cliff" ? mark.radius * CLIFF_TAIL : mark.radius) + MARGIN;

/** What differs beyond every stroke's reach, among the things on the map at `born`: one line a layer with the count. */
export function farChanges(plain: TownModel, painted: TownModel, marks: readonly Stroke[], born: number): string[] {
  const farBy = (extra: number) => ([x, y]: Point) =>
    marks.every((mark) => mark.paths.every((path) => path.length === 0 || nearestOnPolyline(path, x, y).distance > margin(mark) + extra));
  return Object.entries(LAYERS)
    .flatMap(([layer, of]) => {
      const farParts = (model: TownModel) =>
        new Map(
          of(model)
            .filter((thing) => thing.born <= born)
            .map((thing) => [thing.id, thing.whole ? (thing.points.every(farBy(thing.slack ?? 0)) ? thing.points : []) : thing.points.filter(farBy(thing.slack ?? 0)), thing.tag] as const)
            .filter(([, points]) => points.length > 0)
            .map(([id, points, tag]) => [id, [points, tag]] as const),
        );
      const before = farParts(plain);
      const after = farParts(painted);
      const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
        (id) => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)),
      );
      return changed.length === 0 ? [] : [`${layer}: ${changed.length} changed`];
    });
}

// --- clashes: independent of the generator's own geometry helpers ---

const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segmentsCross(p: Point, q: Point, a: Point, b: Point): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(a, b, q);
  const d3 = cross(p, q, a);
  const d4 = cross(p, q, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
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
const edges = (ring: readonly Point[]) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const);
function ringsOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.some((p) => inside(b, p)) || b.some((p) => inside(a, p))) return true;
  return edges(a).some(([p, q]) => edges(b).some(([r, s]) => segmentsCross(p, q, r, s)));
}
/** Terraced houses may share a wall: each footprint is drawn in by 0.4 m a side (the generator lets two boxes overlap by 0.5 m) before the test. */
function drawnIn(ring: readonly Point[], inset: number): Point[] {
  const mx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const my = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  // Every side moves in by IN metres: the ring is scaled by what is left of its nearest side's distance from the middle.
  let near = Infinity;
  ring.forEach(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    const len = Math.sqrt((nx - x) * (nx - x) + (ny - y) * (ny - y)) || 1;
    near = Math.min(near, Math.abs((nx - x) * (my - y) - (ny - y) * (mx - x)) / len);
  });
  const k = near > inset ? 1 - inset / near : 0;
  return ring.map(([x, y]): Point => [mx + (x - mx) * k, my + (y - my) * k]);
}
const IN = 0.4;
/** Two terraced neighbours of one ground overlap by at most 0.5 m, so a house pair is drawn in by a little over half of that a side; a road has no such allowance. */
const PAIR_IN = 0.26;
const ROAD_IN = 0.01;
const bounds = (ring: readonly Point[]) => ({
  x0: Math.min(...ring.map((p) => p[0])),
  x1: Math.max(...ring.map((p) => p[0])),
  y0: Math.min(...ring.map((p) => p[1])),
  y1: Math.max(...ring.map((p) => p[1])),
});

const CELL = 40;
/** Buildings by the grid cells their parts touch, to ask who is near without comparing all pairs. */
function gridOf(model: TownModel, inset = IN) {
  const cells = new Map<string, { id: string; ring: Point[] }[]>();
  for (const b of model.buildings) {
    for (const part of b.parts) {
      const ring = drawnIn(part.ring, inset);
      const box = bounds(ring);
      for (let cx = Math.floor(box.x0 / CELL); cx <= Math.floor(box.x1 / CELL); cx++) {
        for (let cy = Math.floor(box.y0 / CELL); cy <= Math.floor(box.y1 / CELL); cy++) {
          const key = `${cx},${cy}`;
          cells.set(key, [...(cells.get(key) ?? []), { id: b.id, ring }]);
        }
      }
    }
  }
  return cells;
}

/** The longest step of any wall, the places two walls cross, and the houses a wall runs through (as `wall > house`). */
export function wallClashes(model: TownModel): { longest: number; crossings: string[]; throughHouses: string[] } {
  const segs = model.walls.flatMap((w) => w.runs.flatMap((run) => run.slice(1).map((q, i) => ({ id: w.id, p: run[i], q, at: i }))));
  const longest = Math.max(0, ...segs.map(({ p, q }) => Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]))));
  const crossings: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      // Neighbours on one wall share a point; only a wall meeting itself or another counts.
      if (segs[i].id === segs[j].id && Math.abs(i - j) <= 1) continue;
      if (segmentsCross(segs[i].p, segs[i].q, segs[j].p, segs[j].q)) crossings.push(`${segs[i].id} x ${segs[j].id} at ${segs[i].p}`);
    }
  }
  const cells = gridOf(model);
  const hit = new Set<string>();
  for (const { id, p, q } of segs) {
    for (let cx = Math.floor(Math.min(p[0], q[0]) / CELL); cx <= Math.floor(Math.max(p[0], q[0]) / CELL); cx++) {
      for (let cy = Math.floor(Math.min(p[1], q[1]) / CELL); cy <= Math.floor(Math.max(p[1], q[1]) / CELL); cy++) {
        for (const { id: house, ring } of cells.get(`${cx},${cy}`) ?? []) {
          if (inside(ring, p) || inside(ring, q) || edges(ring).some(([r, t]) => segmentsCross(p, q, r, t))) hit.add(`${id} > ${house}`);
        }
      }
    }
  }
  return { longest, crossings, throughHouses: [...hit].sort() };
}

/** The roads with a step longer than `over` metres: a straight chord laid across ground the paint left no street on. */
export function roadsWithLongSteps(model: TownModel, over: number): string[] {
  return model.roads
    .filter((r) => r.points.slice(1).some((p, i) => (p[0] - r.points[i][0]) * (p[0] - r.points[i][0]) + (p[1] - r.points[i][1]) * (p[1] - r.points[i][1]) > over * over))
    .map((r) => r.id)
    .sort();
}

/** Pairs of buildings whose footprints overlap, as sorted id pairs. */
export function overlappingHouses(model: TownModel): string[] {
  const found = new Set<string>();
  for (const list of gridOf(model, PAIR_IN).values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].id === list[j].id) continue;
        const key = [list[i].id, list[j].id].sort().join("|");
        if (!found.has(key) && ringsOverlap(list[i].ring, list[j].ring)) found.add(key);
      }
    }
  }
  return [...found].sort();
}

/** Buildings a road runs through, as `road > building`. */
export function housesUnderRoads(model: TownModel): string[] {
  const cells = gridOf(model, ROAD_IN);
  const found = new Set<string>();
  for (const road of model.roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [p, q] = [road.points[i], road.points[i + 1]];
      for (let cx = Math.floor(Math.min(p[0], q[0]) / CELL); cx <= Math.floor(Math.max(p[0], q[0]) / CELL); cx++) {
        for (let cy = Math.floor(Math.min(p[1], q[1]) / CELL); cy <= Math.floor(Math.max(p[1], q[1]) / CELL); cy++) {
          for (const { id, ring } of cells.get(`${cx},${cy}`) ?? []) {
            const key = `${road.id} > ${id}`;
            if (!found.has(key) && (inside(ring, p) || inside(ring, q) || edges(ring).some(([r, t]) => segmentsCross(p, q, r, t)))) found.add(key);
          }
        }
      }
    }
  }
  return [...found].sort();
}

/** Two small ponds beside the longest great road of the unpainted town, at a quarter and three quarters of its length. */
export function pondsBesideGreatRoad(seed: number): Stroke<TownStrokeKind>[] {
  const roads = town(seed).roads.filter((r) => r.kind === "arterial");
  const length = (points: Point[]) => points.slice(1).reduce((sum, p, i) => sum + Math.sqrt((p[0] - points[i][0]) * (p[0] - points[i][0]) + (p[1] - points[i][1]) * (p[1] - points[i][1])), 0);
  const road = roads.reduce((best, r) => (length(r.points) > length(best.points) ? r : best));
  const total = length(road.points);
  return [0.25, 0.75].map((share, n) => {
    let walked = 0;
    for (let i = 1; i < road.points.length; i++) {
      const [a, b] = [road.points[i - 1], road.points[i]];
      const step = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      if (walked + step >= share * total && step > 0) {
        const t = (share * total - walked) / step;
        // Twenty metres off the road's line, so the pond's edge is within 8 m of it.
        const at: Point = [Math.round(a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / step) * 20), Math.round(a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / step) * 20)];
        return { id: `pond${n}`, kind: "water", radius: 12, paths: [[at, [at[0] + 4, at[1] + 3]]] } as Stroke<TownStrokeKind>;
      }
      walked += step;
    }
    throw new Error("no point on the road");
  });
}

/** What a seam of strokes cost, for the report: metres a far wall moved, landmarks lost, road vertices lost, clashes. */
export function damage(plain: TownModel, painted: TownModel, marks: readonly Stroke[]) {
  const far = ([x, y]: Point) => marks.every((mark) => mark.paths.every((path) => path.length === 0 || nearestOnPolyline(path, x, y).distance > margin(mark)));
  const onLine = (lines: Point[][], [x, y]: Point) => Math.min(Infinity, ...lines.map((line) => nearestOnPolyline(line, x, y).distance));
  const wallMove = Math.max(0, ...painted.walls.flatMap((w) => {
    const base = plain.walls.filter((p) => p.ring === w.ring).flatMap((p) => p.runs);
    return base.length === 0 ? [] : w.runs.flat().filter(far).map((p) => onLine(base, p));
  }));
  const paintedIds = new Set(painted.landmarks.map((l) => l.id));
  const landmarksLost = plain.landmarks.filter((l) => far(l.at) && !paintedIds.has(l.id)).length;
  const paintedRoads = painted.roads.map((r) => r.points);
  const roadVerticesLost = plain.roads.flatMap((r) => r.points).filter((p) => far(p) && onLine(paintedRoads, p) > 0.5).length;
  return { wallMove: Math.round(wallMove), landmarksLost, roadVerticesLost, overlaps: overlappingHouses(painted).length, underRoads: housesUnderRoads(painted).length };
}

/** The lock's source: the lasting block, with houses, whose first house is nearest to the souls given. */
export function blockAround(source: TownModel, souls: number): string {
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

