/*
 * The DM's own roads and bridges (#1456, recipe.drawn). A drawn road is laid as given, not found by a search: the
 * line is thinned by at most a metre and a half and given a vertex every few metres, so side streets can leave it
 * and houses can march along it like any street. It is dated from the founding at the class it was drawn as
 * (grading.ts), and it is the DM's, so nature only answers where it must: the road stops at water's edge unless a
 * drawn bridge carries it over, and crosses a cliff's face (the ink draws a stair there).
 *
 * A drawn road goes round the town's landmarks (a keep, a temple, a hall): the landmark stays where it stands and the
 * road bends round its footprint, so no building of it is crossed. Walls are different, they are documented as crossing.
 *
 * A drawn bridge is a road of kind "bridge" between its two ends, which stand on the banks. An end in the water is
 * moved to the nearest bank, if one is near, else the bridge is dropped and a note says so.
 */
import { DRAWN_BRIDGE, DRAWN_ROAD } from "@/mapwright/lib/town/drawnIds";
import { pointInRing, ringCentroid, segmentHit, simplify } from "@/mapwright/lib/town/geom";
import { direction } from "@/mapwright/lib/trig";
import type { Ground, RawLandmark, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { type Bridge, type TownNote, type TownRecipe } from "@/mapwright/public/town";
import { DRAWN_ROAD_CLASSES, type DrawnBridge, type DrawnRoad, type Point } from "@/mapwright/public/types";

/** How far a drawn line is thinned: a mouse's jitter, no more. */
const THIN = 1.5;
/** A vertex at least this often, so streets can leave the road anywhere and the road follows the ground's tests. */
const SPACING = 12;
/** Metres between the points tested for water along a road. */
const SAMPLE = 2;
/** A bridge carries a road when both its ends are this near the road's line: the bridge decides where the crossing is. */
const BRIDGES_ROAD = 25;
/** How far an end in the water is moved to find a bank, and the steps of the search. */
const BANK_REACH = 40;
const BANK_STEP = 2;
const BANK_DIRECTIONS = 24;
/** A road keeps this far from a landmark's footprint; the hull it goes round is pushed out by it. */
const CLEARANCE = 4;
/** A piece of road shorter than this is not a road. */
const LEAST = 3;

const distance = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
const wet = (ground: Ground, [x, y]: Point) => ground.waterGap(x, y) <= 0;

/** The line with a vertex at least every `SPACING` metres, every vertex it had kept. */
function densify(points: readonly Point[]): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const parts = Math.ceil(distance(a, b) / SPACING);
    for (let k = 1; k <= parts; k++) out.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
  }
  return out;
}

/**
 * The runs of a line that stand on dry ground, found to `SAMPLE` metres. A run keeps the line's own vertices and
 * the dry sample at each edge of the water, so it ends where the road meets the bank.
 */
function dryRuns(line: readonly Point[], ground: Ground): { runs: Point[][]; wet: boolean } {
  const samples: { p: Point; vertex: boolean; wet: boolean }[] = [];
  const sample = (p: Point, vertex: boolean) => samples.push({ p, vertex, wet: wet(ground, p) });
  sample(line[0], true);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const count = Math.ceil(distance(a, b) / SAMPLE);
    for (let k = 1; k < count; k++) sample([a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count], false);
    sample(b, true);
  }
  const runs: Point[][] = [];
  let run: Point[] = [];
  const close = () => {
    if (run.length >= 2) runs.push(run);
    run = [];
  };
  samples.forEach((s, j) => {
    if (s.wet) return close();
    const edge = j === 0 || j === samples.length - 1 || samples[j - 1].wet || samples[j + 1].wet;
    if (s.vertex || edge) run.push(s.p);
  });
  close();
  return { runs, wet: samples.some((s) => s.wet) };
}

interface Span {
  id: string;
  from: Point;
  to: Point;
}

/** The nearest dry point to a point in the water, within reach; the point itself if it is dry; null if there is none. */
function bankNear(ground: Ground, p: Point): Point | null {
  if (!wet(ground, p)) return p;
  for (let r = BANK_STEP; r <= BANK_REACH; r += BANK_STEP) {
    for (let k = 0; k < BANK_DIRECTIONS; k++) {
      const [dx, dy] = direction((2 * Math.PI * k) / BANK_DIRECTIONS);
      const q: Point = [p[0] + r * dx, p[1] + r * dy];
      if (!wet(ground, q)) return q;
    }
  }
  return null;
}

/** The bridges that can be laid: both ends on a bank, and two ends apart. */
function laidBridges(drawn: readonly DrawnBridge[], ground: Ground, notes: TownNote[]): Span[] {
  const out: Span[] = [];
  for (const bridge of drawn) {
    const [from, to] = [bankNear(ground, bridge.from), bankNear(ground, bridge.to)];
    if (!from || !to || distance(from, to) < 1) notes.push({ kind: "bridge-dropped", ref: bridge.id });
    else out.push({ id: bridge.id, from, to });
  }
  return out;
}

/** Where a point stands along a line: the arc length to its nearest point on it, and how far off the line it is. */
function along(line: readonly Point[], [x, y]: Point): { t: number; off: number } {
  let best = { t: 0, off: Infinity };
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.sqrt(dx * dx + dy * dy);
    const u = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (length * length)));
    const off = distance([x, y], [a[0] + u * dx, a[1] + u * dy]);
    if (off < best.off) best = { t: walked + u * length, off };
    walked += length;
  }
  return best;
}

/** The part of a line between two arc lengths, ends interpolated, every vertex between kept. */
function between(line: readonly Point[], from: number, to: number): Point[] {
  const out: Point[] = [];
  let walked = 0;
  const at = (a: Point, b: Point, length: number, t: number): Point => [a[0] + ((b[0] - a[0]) * (t - walked)) / length, a[1] + ((b[1] - a[1]) * (t - walked)) / length];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const length = distance(a, b);
    const end = walked + length;
    if (length > 0 && end >= from && walked <= to) {
      if (out.length === 0) out.push(from <= walked ? a : at(a, b, length, from));
      out.push(to >= end ? b : at(a, b, length, to));
    }
    walked = end;
  }
  return out;
}

/** The bridges that carry a road, left to right along it: both ends on the road's line, the water between them. */
function carriers(line: readonly Point[], bridges: readonly Span[], ground: Ground): { from: Point; to: Point; id: string; t0: number; t1: number }[] {
  const found: { from: Point; to: Point; id: string; t0: number; t1: number }[] = [];
  for (const bridge of bridges) {
    const [a, b] = [along(line, bridge.from), along(line, bridge.to)];
    if (a.off > BRIDGES_ROAD || b.off > BRIDGES_ROAD || Math.abs(a.t - b.t) < 1) continue;
    const [first, last] = a.t < b.t ? [a, b] : [b, a];
    const [from, to] = a.t < b.t ? [bridge.from, bridge.to] : [bridge.to, bridge.from];
    if (!dryRuns(between(line, first.t, last.t), ground).wet) continue;
    found.push({ from, to, id: bridge.id, t0: first.t, t1: last.t });
  }
  found.sort((p, q) => p.t0 - q.t0);
  return found.filter((c, i) => i === 0 || c.t0 >= found[i - 1].t1);
}

/**
 * A road's dry pieces. The road goes on over water only by a drawn bridge that stands on its line: the bridge decides
 * where the crossing is, the road ends at the bridge's end on one bank and starts again at its end on the other.
 * Water with no bridge ends the road there, and what lies beyond is dropped; `clipped` says that happened.
 */
function piecesOf(road: DrawnRoad, ground: Ground, bridges: readonly Span[]): { pieces: Point[][]; clipped: boolean } {
  const line = densify(simplify(road.points, THIN));
  const total = line.reduce((sum, p, i) => sum + (i > 0 ? distance(line[i - 1], p) : 0), 0);
  const over = carriers(line, bridges, ground);
  const cuts = [0, ...over.flatMap((c) => [c.t0, c.t1]), total];
  const pieces: Point[][] = [];
  let clipped = false;
  for (let k = 0; k <= over.length; k++) {
    const part = between(line, cuts[2 * k], cuts[2 * k + 1]);
    if (part.length < 2) continue;
    const { runs, wet: cut } = dryRuns(part, ground);
    clipped ||= cut;
    if (runs.length === 0) continue;
    // Only the runs that stand against a bridge or the road's own start are kept; water with no bridge ends the road.
    const head = k === 0 || distance(runs[0][0], part[0]) < 1e-6 ? runs[0] : null;
    const last = runs[runs.length - 1];
    const tail = k < over.length && distance(last[last.length - 1], part[part.length - 1]) < 1e-6 ? last : null;
    if (head && k > 0) head.unshift(over[k - 1].to);
    if (tail) tail.push(over[k].from);
    const kept = [...new Set([head, tail].filter((r): r is Point[] => r !== null))];
    pieces.push(...kept);
  }
  return { pieces, clipped };
}

/** The footprint of a landmark with every building of every form, as a convex hull pushed out by the clearance. */
function footprint(mark: Pick<RawLandmark, "stages">): Point[] | null {
  const points = mark.stages.flatMap((s) => s.parts.flatMap((part) => part.ring));
  if (points.length < 3) return null;
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (list: Point[]): Point[] => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length >= 2 && (hull[hull.length - 1][0] - hull[hull.length - 2][0]) * (p[1] - hull[hull.length - 2][1]) - (hull[hull.length - 1][1] - hull[hull.length - 2][1]) * (p[0] - hull[hull.length - 2][0]) <= 0) hull.pop();
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  const hull = [...half(sorted), ...half([...sorted].reverse())];
  if (hull.length < 3) return null;
  const [cx, cy] = ringCentroid(hull);
  return hull.map(([x, y]): Point => {
    const d = Math.max(distance([x, y], [cx, cy]), 1e-6);
    return [x + ((x - cx) / d) * CLEARANCE * 1.5, y + ((y - cy) / d) * CLEARANCE * 1.5];
  });
}

const pathLength = (path: readonly Point[]) => path.reduce((sum, p, i) => sum + (i > 0 ? distance(path[i - 1], p) : 0), 0);

/** The line with every stretch that runs inside the convex ring replaced by the shorter way round its edge. */
function goRound(line: readonly Point[], hull: readonly Point[]): Point[] {
  const n = hull.length;
  const out: Point[] = [];
  let inside = pointInRing(hull, line[0][0], line[0][1]);
  let entry: { at: Point; edge: number } | null = null;
  if (!inside) out.push(line[0]);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const hits: { t: number; edge: number }[] = [];
    for (let e = 0; e < n; e++) {
      const t = segmentHit(a, b, hull[e], hull[(e + 1) % n]);
      if (t !== null) hits.push({ t, edge: e });
    }
    hits.sort((p, q) => p.t - q.t);
    for (const { t, edge } of hits) {
      const at: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!inside) {
        entry = { at, edge };
        out.push(at);
        inside = true;
        continue;
      }
      if (entry) {
        const forward: Point[] = [];
        for (let k = (entry.edge + 1) % n; ; k = (k + 1) % n) {
          forward.push(hull[k]);
          if (k === edge) break;
        }
        const backward: Point[] = [];
        for (let k = entry.edge; ; k = (k + n - 1) % n) {
          backward.push(hull[k]);
          if ((k + n - 1) % n === edge) break;
        }
        if (entry.edge !== edge) out.push(...(pathLength([entry.at, ...forward, at]) <= pathLength([entry.at, ...backward, at]) ? forward : backward));
      }
      out.push(at);
      entry = null;
      inside = false;
    }
    if (!inside) out.push(b);
  }
  return out;
}

/** The pieces of a road with every landmark's footprint gone round, one landmark after the next. */
function avoiding(pieces: Point[][], hulls: readonly Point[][]): Point[][] {
  return pieces.map((piece) => {
    let line = piece;
    for (const hull of hulls) line = goRound(line, hull);
    return line;
  });
}

/** What the DM drew, as roads and bridges ready to be laid with the great roads. */
export function drawnRoads(recipe: TownRecipe, ground: Ground, landmarks: readonly Pick<RawLandmark, "stages">[] = []): { roads: RawRoad[]; bridges: Bridge[]; notes: TownNote[] } {
  const roads: RawRoad[] = [];
  const bridges: Bridge[] = [];
  const notes: TownNote[] = [];
  const drawn = recipe.drawn;
  if (!drawn) return { roads, bridges, notes };

  const hulls = landmarks.map(footprint).filter((hull): hull is Point[] => hull !== null);
  const spans = laidBridges(drawn.bridges, ground, notes);
  for (const span of spans) {
    const id = `${DRAWN_BRIDGE}${span.id}`;
    roads.push({ id, way: id, kind: "bridge", points: [span.from, span.to], raw: [0, 0], stem: "Bridge", drawnClass: 1 });
    bridges.push({ id, road: id, a: span.from, b: span.to, stages: [{ kind: "bridge", born: 0 }] });
  }
  for (const road of drawn.roads) {
    const way = `${DRAWN_ROAD}${road.id}`;
    const drawnClass = DRAWN_ROAD_CLASSES.indexOf(road.class) as 0 | 1 | 2 | 3;
    const before = roads.length;
    const { pieces, clipped } = piecesOf(road, ground, spans);
    avoiding(pieces, hulls).forEach((points, k) => {
      const length = points.reduce((sum, p, i) => sum + (i > 0 ? distance(points[i - 1], p) : 0), 0);
      if (points.length < 2 || length < LEAST) return;
      roads.push({ id: k === 0 ? way : `${way}~${k}`, way, kind: "street", points, raw: points.map(() => 0), stem: null, drawnClass });
    });
    // A road drawn wholly on water has no dry ground to lie on.
    if (roads.length === before) notes.push({ kind: "road-dropped", ref: way });
    // A road kept in part: the water cut it and no drawn bridge carried it on.
    else if (clipped) notes.push({ kind: "road-clipped", ref: way });
  }
  return { roads, bridges, notes };
}
