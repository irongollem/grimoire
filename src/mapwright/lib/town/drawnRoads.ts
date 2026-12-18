/*
 * The DM's own roads and bridges (#1456, recipe.drawn). A drawn road is laid as given, not found by a search: the
 * line is thinned by at most a metre and a half and given a vertex every few metres, so side streets can leave it
 * and houses can march along it like any street. It is dated from the founding at the class it was drawn as
 * (grading.ts), and it is the DM's, so nature only answers where it must: the road stops at water's edge unless a
 * drawn bridge carries it over, and crosses a cliff's face (the ink draws a stair there).
 *
 * A drawn bridge is a road of kind "bridge" between its two ends, which stand on the banks. An end in the water is
 * moved to the nearest bank, if one is near, else the bridge is dropped and a note says so.
 */
import { DRAWN_BRIDGE, DRAWN_ROAD } from "@/mapwright/lib/town/drawnIds";
import { simplify } from "@/mapwright/lib/town/geom";
import { direction } from "@/mapwright/lib/trig";
import type { Ground, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { type Bridge, type TownNote, type TownRecipe } from "@/mapwright/public/town";
import { DRAWN_ROAD_CLASSES, type DrawnBridge, type DrawnRoad, type Point } from "@/mapwright/public/types";

/** How far a drawn line is thinned: a mouse's jitter, no more. */
const THIN = 1.5;
/** A vertex at least this often, so streets can leave the road anywhere and the road follows the ground's tests. */
const SPACING = 12;
/** Metres between the points tested for water along a road. */
const SAMPLE = 2;
/** A bridge carries the road when its end is this near where the road comes to water. */
const BRIDGES_ROAD = 25;
/** How far an end in the water is moved to find a bank, and the steps of the search. */
const BANK_REACH = 40;
const BANK_STEP = 2;
const BANK_DIRECTIONS = 24;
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
function dryRuns(line: readonly Point[], ground: Ground): Point[][] {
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
  return runs;
}

/** The bridge, if any, with an end near `at` and the other end near `to`: the road goes by its ends. */
function carrying(bridges: readonly Span[], at: Point, to: Point): Span | null {
  let found: Span | null = null;
  let best = Infinity;
  for (const bridge of bridges) {
    for (const [near, far] of [[bridge.from, bridge.to], [bridge.to, bridge.from]] as const) {
      const [d1, d2] = [distance(near, at), distance(far, to)];
      if (d1 > BRIDGES_ROAD || d2 > BRIDGES_ROAD || d1 + d2 >= best) continue;
      found = { id: bridge.id, from: near, to: far };
      best = d1 + d2;
    }
  }
  return found;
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

/** A road's dry pieces: it goes on over water only by a bridge that meets it on both banks, and ends at the first water else. */
function piecesOf(road: DrawnRoad, ground: Ground, bridges: readonly Span[]): Point[][] {
  const runs = dryRuns(densify(simplify(road.points, THIN)), ground);
  const out: Point[][] = [];
  let carried: Point[] = [];
  for (let i = 0; i < runs.length; i++) {
    const run = [...carried, ...runs[i]];
    const next = runs[i + 1];
    const span = next ? carrying(bridges, run[run.length - 1], next[0]) : null;
    if (!next || !span) {
      // The road stops at the water: what lies beyond is dropped.
      out.push(run);
      break;
    }
    out.push([...run, span.from]);
    carried = [span.to];
  }
  return out;
}

/** What the DM drew, as roads and bridges ready to be laid with the great roads. */
export function drawnRoads(recipe: TownRecipe, ground: Ground): { roads: RawRoad[]; bridges: Bridge[]; notes: TownNote[] } {
  const roads: RawRoad[] = [];
  const bridges: Bridge[] = [];
  const notes: TownNote[] = [];
  const drawn = recipe.drawn;
  if (!drawn) return { roads, bridges, notes };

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
    piecesOf(road, ground, spans).forEach((points, k) => {
      const length = points.reduce((sum, p, i) => sum + (i > 0 ? distance(points[i - 1], p) : 0), 0);
      if (points.length < 2 || length < LEAST) return;
      roads.push({ id: k === 0 ? way : `${way}~${k}`, way, kind: "street", points, raw: points.map(() => 0), stem: null, drawnClass });
    });
    // A road drawn wholly on water has no dry ground to lie on.
    if (roads.length === before) notes.push({ kind: "road-dropped", ref: way });
  }
  return { roads, bridges, notes };
}
