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

/** The recipe as if the brush had not touched it, main rivers excepted; null when no stroke stays put. */
export function baselineRecipe(recipe: TownRecipe): TownRecipe | null {
  if (!recipe.strokes.some(staysPut)) return null;
  return { ...recipe, strokes: recipe.strokes.filter((stroke) => !staysPut(stroke)) };
}

/** Whether a point is where the painted run, and not the baseline, is the town. */
export function reachOf(recipe: TownRecipe): (p: Point) => boolean {
  const marks = recipe.strokes
    .filter(staysPut)
    .map((stroke) => ({ paths: stroke.paths, reach: (stroke.kind === "cliff" ? CLIFF_TAIL : 1) * stroke.radius + SEAM }));
  return ([x, y]) => marks.some((mark) => mark.paths.some((path) => path.length > 0 && nearestOnPolyline(path, x, y).distance <= mark.reach));
}

/**
 * A road is on the map from its earliest vertex. Cutting a stretch off its start must not make it a later road, or
 * what is left far from the paint would come and go with the population differently from the baseline's.
 */
function bornEarly(raw: number[], of: RawRoad): number[] {
  if (raw.length > 0) raw[0] = Math.min(raw[0], ...of.raw);
  return raw;
}

/** The points, none when the way is straight, that carry a road from one end of the paint to the other; null if none can. */
export type Link = (a: Point, b: Point) => Point[] | null;

/**
 * One road drawn on both grounds: the baseline's wherever the paint does not reach, and the painted run's own line
 * where it does. A road that leaves the paint behind goes on as the baseline, by a way round if the paint is in the
 * way, and ends where there is none. Whatever the two grounds do differently far from the paint is a ripple of the
 * growth, and the baseline stands.
 */
function weave(plain: RawRoad, painted: RawRoad, link: Link, near: (p: Point) => boolean): RawRoad {
  const first = plain.points.findIndex(near);
  // The paint is not on the baseline's road, and the road is not drawn into it.
  if (first < 0) return plain;
  const last = plain.points.length - 1 - [...plain.points].reverse().findIndex(near);
  const mine = (road: RawRoad) => road.points.flatMap((p, i) => (near(p) ? [i] : []));
  const own = mine(painted);
  // The painted run's first stretch inside the reach.
  const run: number[] = [];
  for (const i of own) {
    if (run.length > 0 && i !== run[run.length - 1] + 1) break;
    run.push(i);
  }
  const pieces = [
    { points: plain.points.slice(0, first), raw: plain.raw.slice(0, first) },
    { points: run.map((i) => painted.points[i]), raw: run.map((i) => painted.raw[i]) },
    { points: plain.points.slice(last + 1), raw: plain.raw.slice(last + 1) },
  ].filter((piece) => piece.points.length > 0);
  const points: Point[] = [];
  const raw: number[] = [];
  for (const piece of pieces) {
    const from = points[points.length - 1];
    // A step the baseline took itself is its own; only what the paint came between is joined.
    const stepped = from && plain.points.some((p, i) => p[0] === from[0] && p[1] === from[1] && plain.points[i + 1]?.[0] === piece.points[0][0] && plain.points[i + 1]?.[1] === piece.points[0][1]);
    // The road goes round the paint, or ends there if it cannot.
    const between = from && !stepped ? link(from, piece.points[0]) : [];
    if (between === null) break;
    for (const p of between) {
      points.push(p);
      raw.push(raw[raw.length - 1]);
    }
    points.push(...piece.points);
    raw.push(...piece.raw);
  }
  return { ...plain, points, raw: bornEarly(raw, plain) };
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
      const woven = weave(road, other, link, near);
      if (woven.points.length > 1) out.push(woven);
    } else if (road.points.some(near)) {
      // The painted ground has no such road: what lies clear of the paint stays.
      const kept = leading(road, (p) => !near(p));
      if (kept) out.push(kept);
    } else {
      out.push(road);
    }
  }
  for (const { key, road } of keyed(painted)) {
    if (had.has(key)) continue;
    const kept = leading(road, near);
    if (kept) out.push(kept);
  }
  return out;
}

/** The first run of a road's points that pass, if it has two. */
function leading(road: RawRoad, passes: (p: Point) => boolean): RawRoad | null {
  const first = road.points.findIndex(passes);
  if (first < 0) return null;
  let end = first;
  while (end < road.points.length && passes(road.points[end])) end++;
  if (end - first < 2) return null;
  return { ...road, points: road.points.slice(first, end), raw: bornEarly(road.raw.slice(first, end), road) };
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
