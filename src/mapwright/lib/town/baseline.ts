/*
 * A stroke edits the plain town only where it reaches (#1456). The generator is a long chain of searches, queues
 * and counts over the whole sheet, so one pond on the edge can shift a wall ring, a street or a house a kilometre
 * away, and the whole of the city's growth with them. Nothing in that chain can be made to forget a change, so it
 * is not asked to: the town is grown twice, once as if the brush had never touched it (the baseline) and once on the
 * painted ground, and the painted run is kept only inside the reach of the strokes. Outside it the baseline stands,
 * at every population, and the clock that dates it is the baseline's too.
 *
 * Only strokes that stay put count: a river that could be the town's main river moves the centre itself, so it is
 * part of the baseline and never of the reach.
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { CLIFF_TAIL } from "@/mapwright/lib/strokes";
import type { Clock } from "@/mapwright/lib/town/clock";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { assignRuns, runsOf } from "@/mapwright/lib/town/seamRuns";
import { isMainRiver } from "@/mapwright/lib/town/ground";
import type { RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point, Stroke } from "@/mapwright/public/types";

/** Metres past a stroke's own reach inside which the painted run is kept: the town beside the paint is its own. */
const SEAM = 100;

/** A brushed river that is not the main one is a brook: the town takes no notice of it. */
export function staysPut(stroke: Stroke): boolean {
  return stroke.kind !== "river" || !isMainRiver(stroke);
}

/** Whether the DM drew anything by hand: roads, walls, bridges or districts. */
export const hasDrawn = (recipe: TownRecipe): boolean => {
  const d = recipe.drawn;
  return d !== undefined && d.roads.length + d.walls.length + d.bridges.length + d.districts.length > 0;
};

/**
 * The recipe as if neither the brush nor the pen had touched it, main rivers excepted: no stroke that stays put and
 * no drawn feature at all. Null when there is neither.
 */
export function baselineRecipe(recipe: TownRecipe): TownRecipe | null {
  if (!recipe.strokes.some(staysPut) && !hasDrawn(recipe)) return null;
  const { drawn: _drawn, ...rest } = recipe;
  return { ...rest, strokes: recipe.strokes.filter((stroke) => !staysPut(stroke)) };
}

/** Metres past a drawn feature inside which the drawn run is the town: a road's verge, the street beside a wall. */
export const DRAWN_REACH = 60;

/**
 * The lines the DM drew, each with its own reach in metres: a road's or wall's polyline, a district's ring closed
 * on itself, a bridge's span. Every kind is here, so one buffer serves them all.
 */
export function drawnLines(recipe: TownRecipe): { path: Point[]; reach: number }[] {
  const d = recipe.drawn;
  if (!d) return [];
  const reach = DRAWN_REACH + SEAM;
  return [
    ...d.roads.map((r) => ({ path: r.points, reach })),
    ...d.walls.map((w) => ({ path: w.closed ? [...w.points, w.points[0]] : w.points, reach })),
    ...d.bridges.map((b) => ({ path: [b.from, b.to], reach })),
    ...d.districts.map((x) => ({ path: [...x.ring, x.ring[0]], reach })),
  ];
}

/** Whether a point is within reach of anything the DM drew by hand. */
export function drawnReach(recipe: TownRecipe): (p: Point) => boolean {
  const lines = drawnLines(recipe);
  return ([x, y]) => lines.some(({ path, reach }) => path.length > 0 && nearestOnPolyline(path, x, y).distance <= reach);
}

/**
 * Where the painted or drawn run, and not the baseline, is the town. `painted(p)` is the stricter question the seam band
 * must not answer: whether a stroke's own footprint (its radius) is on `p`. A thing the paint does not cover keeps its
 * place however near the band it stands. `drawn(p)` is the reach of the drawn features alone.
 */
export type Reach = ((p: Point) => boolean) & { painted?: (p: Point) => boolean; drawn?: (p: Point) => boolean };

/** Whether a point is where the painted or drawn run, and not the baseline, is the town. */
export function reachOf(recipe: TownRecipe): Reach {
  // Each path with its box grown by the reach: a point outside the box is not near, and most points are asked about far from the paint.
  const marks = recipe.strokes.filter(staysPut).flatMap((stroke) => {
    const reach = (stroke.kind === "cliff" ? CLIFF_TAIL : 1) * stroke.radius + SEAM;
    return stroke.paths
      .filter((path) => path.length > 0)
      .map((path) => {
        let x0 = Infinity;
        let x1 = -Infinity;
        let y0 = Infinity;
        let y1 = -Infinity;
        // A loop, not Math.min(...path): a long path would overflow the call's argument limit.
        for (const [x, y] of path) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        return { path, reach, radius: stroke.radius, x0: x0 - reach, x1: x1 + reach, y0: y0 - reach, y1: y1 + reach };
      });
  });
  const drawn = drawnReach(recipe);
  const near: Reach = (p) => marks.some((m) => p[0] >= m.x0 && p[0] <= m.x1 && p[1] >= m.y0 && p[1] <= m.y1 && nearestOnPolyline(m.path, p[0], p[1]).distance <= m.reach) || drawn(p);
  near.painted = (p) => marks.some((m) => p[0] >= m.x0 && p[0] <= m.x1 && p[1] >= m.y0 && p[1] <= m.y1 && nearestOnPolyline(m.path, p[0], p[1]).distance <= m.radius);
  near.drawn = drawn;
  return near;
}

/**
 * A road is on the map from its earliest vertex. Cutting a stretch off its start must not make it a later road, or
 * what is left far from the paint would come and go with the population differently from the baseline's.
 */
function bornEarly(raw: number[], of: RawRoad): number[] {
  if (raw.length === 0) return raw;
  // A loop, not Math.min(...of.raw): a road with a long raw list would overflow the call's argument limit.
  let earliest = raw[0];
  for (const r of of.raw) if (r < earliest) earliest = r;
  raw[0] = earliest;
  return raw;
}

/** The points, none when the way is straight, that carry a road from one end of the paint to the other; null if none can. */
export type Link = (a: Point, b: Point) => Point[] | null;

interface Piece {
  points: Point[];
  raw: number[];
  /** The painted run's, not the baseline's. */
  painted: boolean;
}

/**
 * One road drawn on both grounds: the baseline's wherever the paint does not reach, and the painted run's own line
 * where it does, stretch by stretch: every separate run of the baseline's road inside the reach is replaced on its
 * own, and what lies between two of them is the baseline's and never dropped. Where the paint is in the way the
 * road goes round it; where there is no way round it ends, and the rest of it goes on as a road of its own.
 */
function weave(plain: RawRoad, painted: RawRoad, link: Link, near: (p: Point) => boolean): RawRoad[] {
  const mine = runsOf(plain.points, near);
  // The paint is not on the baseline's road, and the road is not drawn into it.
  if (mine.length === 0) return [plain];
  const theirs = runsOf(painted.points, near);
  const given = assignRuns(
    mine.map(([a, b]) => plain.points.slice(a, b + 1)),
    theirs.map(([a, b]) => painted.points.slice(a, b + 1)),
  );
  const pieces: Piece[] = [];
  const take = (from: RawRoad, a: number, b: number) => {
    if (b > a) pieces.push({ points: from.points.slice(a, b), raw: from.raw.slice(a, b), painted: from === painted });
  };
  let at = 0;
  mine.forEach(([first, last], i) => {
    take(plain, at, first);
    for (const j of given[i]) take(painted, theirs[j][0], theirs[j][1] + 1);
    at = last + 1;
  });
  take(plain, at, plain.points.length);

  const roads: RawRoad[] = [];
  let points: Point[] = [];
  let raw: number[] = [];
  const close = () => {
    if (points.length > 1) roads.push({ ...plain, id: roads.length === 0 ? plain.id : `${plain.id}~${roads.length}`, points, raw: roads.length === 0 ? bornEarly(raw, plain) : raw });
    points = [];
    raw = [];
  };
  const linked = new Map<string, Point[] | null>();
  const joined = (a: Point, b: Point) => {
    const key = `${a}|${b}`;
    if (!linked.has(key)) linked.set(key, link(a, b));
    return linked.get(key) ?? null;
  };
  /** A step the baseline took itself is its own; only what the paint came between is joined. */
  const steppedBy = (from: Point, to: Point) =>
    plain.points.some((p, i) => p[0] === from[0] && p[1] === from[1] && plain.points[i + 1]?.[0] === to[0] && plain.points[i + 1]?.[1] === to[1]);
  pieces.forEach((piece, k) => {
    const from = points[points.length - 1];
    // A painted piece that no way leads to or from would be a road of its own in the middle of nowhere: it is left out.
    const next = pieces[k + 1];
    const cutIn = from === undefined || (!steppedBy(from, piece.points[0]) && joined(from, piece.points[0]) === null);
    const cutOut = next === undefined || joined(piece.points[piece.points.length - 1], next.points[0]) === null;
    if (piece.painted && pieces.length > 1 && cutIn && cutOut) return;
    const stepped = from && steppedBy(from, piece.points[0]);
    const between = from && !stepped ? joined(from, piece.points[0]) : [];
    // No way round: the road ends here, and the part past the paint is a road of its own.
    if (between === null) close();
    for (const p of between ?? []) {
      points.push(p);
      raw.push(raw[raw.length - 1]);
    }
    points.push(...piece.points);
    raw.push(...piece.raw);
  });
  close();
  return roads;
}

/** Roads on the baseline, with the painted run's where the strokes reach: by id, the baseline's order first. */
export function weaveRoads(
  plain: readonly RawRoad[],
  painted: readonly RawRoad[],
  near: (p: Point) => boolean,
  link: Link,
): RawRoad[] {
  // Two roads can start from one place and share an id: the k-th of an id answers to the k-th on the other ground.
  const keyed = (roads: readonly RawRoad[]) => {
    const seen = new Map<string, number>();
    return roads.map((road) => {
      const k = seen.get(road.id) ?? 0;
      seen.set(road.id, k + 1);
      return { key: `${road.id}#${k}`, road };
    });
  };
  const own = new Map(keyed(painted).map(({ key, road }) => [key, road]));
  const out: RawRoad[] = [];
  const had = new Set<string>();
  for (const { key, road } of keyed(plain)) {
    had.add(key);
    const other = own.get(key);
    if (other) {
      out.push(...weave(road, other, link, near));
    } else if (road.points.some(near)) {
      // The painted ground has no such road: what lies clear of the paint stays.
      out.push(...stretches(road, (p) => !near(p)));
    } else {
      out.push(road);
    }
  }
  for (const { key, road } of keyed(painted)) {
    if (had.has(key)) continue;
    out.push(...stretches(road, near));
  }
  return out;
}

/** Every run of a road's points that pass, if it has two: the first keeps the road's id, the rest are roads of their own. */
function stretches(road: RawRoad, passes: (p: Point) => boolean): RawRoad[] {
  const out: RawRoad[] = [];
  for (const [first, last] of runsOf(road.points, passes)) {
    if (last - first < 1) continue;
    const raw = road.raw.slice(first, last + 1);
    out.push({ ...road, id: out.length === 0 ? road.id : `${road.id}~${out.length}`, points: road.points.slice(first, last + 1), raw: out.length === 0 ? bornEarly(raw, road) : raw });
  }
  return out;
}

/** The baseline's houses outside the reach and the painted run's inside it, each with its lot. */
export function weaveHouses(
  plain: { lots: readonly RawLot[]; buildings: readonly RawBuilding[] },
  painted: { lots: readonly RawLot[]; buildings: readonly RawBuilding[] },
  near: (p: Point) => boolean,
): { lots: RawLot[]; buildings: RawBuilding[]; fromPainted: ReadonlySet<string> } {
  const at = (b: RawBuilding) => ringCentroid(b.parts[0].ring);
  const mine = painted.buildings.filter((b) => near(at(b)));
  const theirs = plain.buildings.filter((b) => !near(at(b)));
  const taken = new Set(mine.map((b) => b.id));
  const buildings = [...theirs.filter((b) => !taken.has(b.id)), ...mine];
  const lotsOf = (source: readonly RawLot[], of: readonly RawBuilding[]) => {
    const ids = new Set(of.map((b) => b.lot));
    return source.filter((lot) => ids.has(lot.id));
  };
  const lots = [...lotsOf(plain.lots, theirs.filter((b) => !taken.has(b.id))), ...lotsOf(painted.lots, mine)];
  return { lots, buildings, fromPainted: taken };
}

/**
 * The baseline's clock over the woven town: a house of the baseline keeps its date, and a house the painted run
 * put in is dated by the raw time it stands at, so nothing far from the paint is re-dated by a house gained or lost.
 */
export function plainClock(plain: Clock, buildings: readonly RawBuilding[], fromPainted: ReadonlySet<string>): Clock {
  const bornOf = new Map<string, number>();
  for (const b of buildings) {
    const held = plain.bornOf.get(b.id);
    bornOf.set(b.id, fromPainted.has(b.id) || held === undefined ? plain.toBorn(b.born) : held);
  }
  return { toBorn: plain.toBorn, bornOf, dwellingBorn: plain.dwellingBorn, capacity: plain.capacity };
}
