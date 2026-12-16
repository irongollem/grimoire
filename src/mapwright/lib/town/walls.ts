/*
 * The town walls (#1456). Each ring's line is the edge the town had at a fixed raw time, so it never depends on
 * how fortified the town is: that only says whether a ring exists and when it is built. Gates are cut later,
 * where the great roads turned out to cross, and where the DM pinned one.
 */
import { randRange, stage } from "@/mapwright/lib/hash";
import { nearestOnPolyline, resample } from "@/mapwright/lib/polyline";
import { segmentHit } from "@/mapwright/lib/town/geom";
import { quantise, rawToRadius, type Tuning } from "@/mapwright/lib/town/params";
import type { Corridor, Frame, GatedWall, Ground, RawRoad } from "@/mapwright/lib/town/stageTypes";
import { angleOf, direction } from "@/mapwright/lib/trig";
import type { Gate } from "@/mapwright/public/town";
import type { Pin, Point, Seed } from "@/mapwright/public/types";

const JITTER = stage("town.wallJitter");

/** Raw time of the edge each ring follows, inner first, and the metres between its vertices. */
const RINGS = [
  { raw: 0.36, spacing: 44 },
  { raw: 0.8, spacing: 60 },
] as const;
const RAYS = 96;
/** A wall stands this far outside the edge, and this far from water. */
const OUTSET = 12;
const WATER_MARGIN = 5;
/** Runs no longer than this many points are not worth a wall. */
const SHORTEST_DROPPED = 4;
const MERGE_GATES = 12;
const TOWER_CLEAR = 16;
const PIN_REACH = 120;

function distance(a: Point, b: Point): number {
  return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
}

/** The closed outline at raw time `raw`, one point per ray. */
function outline(frame: Frame, raw: number, spread: number): Point[] {
  const [cx, cy] = frame.centre;
  const reach = rawToRadius(raw, spread) * 1.5;
  let points: Point[] = [];
  for (let i = 0; i < RAYS; i++) {
    const [c, s] = direction((i / RAYS) * 2 * Math.PI);
    let low = 20;
    let high = reach;
    for (let k = 0; k < 12; k++) {
      const middle = (low + high) / 2;
      if (frame.sBase(cx + c * middle, cy + s * middle) < raw) low = middle;
      else high = middle;
    }
    points.push([cx + c * (low + OUTSET), cy + s * (low + OUTSET)]);
  }
  for (let pass = 0; pass < 3; pass++) {
    points = points.map((q, i): Point => {
      const p = points[(i + RAYS - 1) % RAYS];
      const r = points[(i + 1) % RAYS];
      return [(p[0] + 2 * q[0] + r[0]) / 4, (p[1] + 2 * q[1] + r[1]) / 4];
    });
  }
  return points;
}

/** The stretches of a closed outline that can be walled; a whole one repeats its first point. */
function runsOf(points: Point[], stands: (p: Point) => boolean): Point[][] {
  const ok = points.map(stands);
  const gap = ok.indexOf(false);
  if (gap < 0) return [[...points, points[0]]];
  const runs: Point[][] = [];
  let run: Point[] = [];
  // Starting just after a break, so a run over the first ray is not cut in two.
  for (let k = 1; k <= points.length; k++) {
    const i = (gap + k) % points.length;
    if (ok[i]) {
      run.push(points[i]);
      continue;
    }
    if (run.length > SHORTEST_DROPPED) runs.push(run);
    run = [];
  }
  return runs;
}

export function contourWalls(input: { seed: Seed; tuning: Tuning; ground: Ground; frame: Frame }): Corridor[] {
  const { seed, tuning, ground, frame } = input;
  const [cx, cy] = frame.centre;
  const { x0, y0, x1, y1 } = ground.bounds;

  const stands = ([x, y]: Point) =>
    x >= x0 &&
    x <= x1 &&
    y >= y0 &&
    y <= y1 &&
    ground.waterGap(x, y) >= WATER_MARGIN &&
    (!ground.mainCourse || ground.side(x, y) === frame.side);

  const corridors: Corridor[] = [];
  RINGS.forEach(({ raw, spacing }, ring) => {
    const born = tuning.wallBorn[ring];
    if (born === null) return;
    const runs = runsOf(outline(frame, raw, tuning.spread), stands).map((run) => {
      const spaced = resample(run, spacing);
      return spaced.flatMap((p, i): Point[] => {
        if (i === 0 || i === spaced.length - 1) return [p];
        // A chord between two dry points can still clip water.
        if (!stands(p)) return [];
        const length = distance(p, frame.centre);
        const by = length > 0 ? randRange(seed, JITTER, quantise(p[0]), quantise(p[1]), -8, 8, ring) / length : 0;
        const moved: Point = [p[0] + (p[0] - cx) * by, p[1] + (p[1] - cy) * by];
        return [stands(moved) ? moved : p];
      });
    });
    corridors.push({ ring, born, runs });
  });
  return corridors;
}

/** Each segment of the runs. */
function segmentsOf(runs: readonly Point[][]): [Point, Point][] {
  return runs.flatMap((run) => run.slice(1).map((b, i): [Point, Point] => [run[i], b]));
}

function wallAngle(a: Point, b: Point): number {
  return angleOf(b[0] - a[0], b[1] - a[1]);
}

function byPlace(a: Gate, b: Gate): number {
  return a.at[0] - b.at[0] || a.at[1] - b.at[1] || (a.road < b.road ? -1 : a.road > b.road ? 1 : 0);
}

function crossings(corridor: Corridor, arterials: readonly RawRoad[]): Gate[] {
  const walls = segmentsOf(corridor.runs);
  const found: Gate[] = [];
  for (const road of arterials) {
    for (const [p, q] of segmentsOf([road.points])) {
      for (const [a, b] of walls) {
        const t = segmentHit(p, q, a, b);
        if (t === null) continue;
        const at: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        found.push({ at, angle: wallAngle(a, b), road: road.id, pin: null });
      }
    }
  }
  return found.sort(byPlace);
}

/** The nearest spot on the wall within reach of the pin, as a gate. */
function pinnedGate(corridor: Corridor, pin: Pin, arterials: readonly RawRoad[]): Gate | null {
  let gate: Gate | null = null;
  let nearest = PIN_REACH;
  for (const [a, b] of segmentsOf(corridor.runs)) {
    const hit = nearestOnPolyline([a, b], pin.x, pin.y);
    if (hit.distance > nearest || (gate && hit.distance === nearest)) continue;
    nearest = hit.distance;
    const at: Point = [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t];
    gate = { at, angle: wallAngle(a, b), road: "", pin: pin.id };
  }
  if (!gate) return null;
  let roadDistance = Infinity;
  // In id order, so the first of two equally near roads is always the same one.
  for (const road of arterials) {
    const away = nearestOnPolyline(road.points, gate.at[0], gate.at[1]).distance;
    if (away < roadDistance) {
      roadDistance = away;
      gate.road = road.id;
    }
  }
  return gate;
}

export function gateWalls(input: {
  corridors: readonly Corridor[];
  roads: readonly RawRoad[];
  pins: readonly Pin[];
}): GatedWall[] {
  const { corridors, roads, pins } = input;
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const arterials = roads.filter((r) => r.kind === "arterial").sort(byId);
  const gatePins = pins.filter((p) => p.kind === "gate").sort(byId);
  const outermost = Math.max(...corridors.map((c) => c.ring));

  return corridors.map((corridor) => {
    const gates: Gate[] = [];
    for (const gate of crossings(corridor, arterials)) {
      if (gates.every((g) => distance(g.at, gate.at) >= MERGE_GATES)) gates.push(gate);
    }
    if (corridor.ring === outermost) {
      for (const pin of gatePins) {
        const gate = pinnedGate(corridor, pin, arterials);
        if (!gate) continue;
        const same = gates.find((g) => distance(g.at, gate.at) < MERGE_GATES);
        // The road's own crossing keeps its place and takes the pin.
        if (!same) gates.push(gate);
        else if (same.pin === null) same.pin = pin.id;
      }
    }
    const towers = corridor.runs.flatMap((run) => {
      const closed = run.length > 1 && distance(run[0], run[run.length - 1]) === 0;
      return (closed ? run.slice(0, -1) : run).filter((v) => gates.every((g) => distance(g.at, v) > TOWER_CLEAR));
    });
    return { ring: corridor.ring, born: corridor.born, runs: corridor.runs, gates, towers };
  });
}
