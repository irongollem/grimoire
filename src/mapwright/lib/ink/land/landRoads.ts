/*
 * The roads of a land at a year (#1456, story 10, design 12 frames 07 and 08): a track is dotted, a road is one line, a
 * highway is two. A road is born at `born` as a track and climbs to its class vertex by vertex as the year passes
 * `since`, so one road changes class along its length with no pop: each class run is drawn on its own. Where a road
 * crosses a river that is not a brook, two short ticks across the water stand for the bridge.
 */
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { visibleRuns, riverWidth } from "@/mapwright/lib/ink/land/landLines";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import type { OpSink } from "@/mapwright/lib/ink/types";
import { landAt, type RoadAt } from "@/mapwright/lib/land/eras";
import { simplifyLine } from "@/mapwright/lib/polyline";
import type { LandModel } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Units the pen's line of a road is simplified within: finer than the hand's own wobble. */
const TOLERANCE = 0.45;
/** Metres: a side of the grid that finds the river a road crosses. */
const CELL = 8000;
/** Units: the least a river's drawn width must be for a bridge to be worth a mark. */
const LEAST_WIDTH = 0.5;

export interface RoadRun {
  cls: 0 | 1 | 2;
  points: Point[];
}

/** One road cut into runs of one class, the segment ending at a vertex being the class that vertex has. */
export function roadRuns(road: RoadAt): RoadRun[] {
  const { points } = road.road;
  const { classes } = road;
  if (points.length < 2) return [];
  const runs: RoadRun[] = [];
  let from = 0;
  let cls = classes[1];
  for (let j = 2; j < points.length; j++) {
    if (classes[j] === cls) continue;
    runs.push({ cls, points: points.slice(from, j) });
    from = j - 1;
    cls = classes[j];
  }
  runs.push({ cls, points: points.slice(from) });
  return runs;
}

interface RiverSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  flow: number;
}

/** The segments of the rivers that are not brooks, by the grid cells they touch. */
interface RiverIndex {
  segments: RiverSegment[];
  cells: Map<number, number[]>;
}

const cellKey = (cx: number, cy: number): number => (cx + 4096) * 8192 + (cy + 4096);

const indexed = new WeakMap<LandModel, RiverIndex>();

function riverIndex(model: LandModel): RiverIndex {
  const held = indexed.get(model);
  if (held) return held;
  const index: RiverIndex = { segments: [], cells: new Map() };
  for (const river of model.rivers) {
    if (river.brook) continue;
    for (let i = 1; i < river.points.length; i++) {
      const [ax, ay] = river.points[i - 1];
      const [bx, by] = river.points[i];
      const id = index.segments.length;
      index.segments.push({ ax, ay, bx, by, flow: river.flow[i] ?? river.flow[river.flow.length - 1] });
      for (let cy = Math.floor(Math.min(ay, by) / CELL); cy <= Math.floor(Math.max(ay, by) / CELL); cy++) {
        for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++) {
          const key = cellKey(cx, cy);
          const list = index.cells.get(key);
          if (list) list.push(id);
          else index.cells.set(key, [id]);
        }
      }
    }
  }
  indexed.set(model, index);
  return index;
}

/** Where segment a-b crosses c-d, if it does. */
function crossing(ax: number, ay: number, bx: number, by: number, s: RiverSegment): [x: number, y: number] | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = s.bx - s.ax;
  const sy = s.by - s.ay;
  const denom = rx * sy - ry * sx;
  if (denom === 0) return null;
  const t = ((s.ax - ax) * sy - (s.ay - ay) * sx) / denom;
  const u = ((s.ax - ax) * ry - (s.ay - ay) * rx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [ax + t * rx, ay + t * ry] : null;
}

/** Each place the run crosses a river, with the flow there and the way the road runs (metres). */
export function bridgesOf(model: LandModel, run: readonly Point[]): { x: number; y: number; flow: number; dx: number; dy: number }[] {
  const index = riverIndex(model);
  const out: { x: number; y: number; flow: number; dx: number; dy: number }[] = [];
  for (let i = 1; i < run.length; i++) {
    const [ax, ay] = run[i - 1];
    const [bx, by] = run[i];
    const seen = new Set<number>();
    for (let cy = Math.floor(Math.min(ay, by) / CELL); cy <= Math.floor(Math.max(ay, by) / CELL); cy++) {
      for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++) {
        for (const id of index.cells.get(cellKey(cx, cy)) ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          const at = crossing(ax, ay, bx, by, index.segments[id]);
          if (at) out.push({ x: at[0], y: at[1], flow: index.segments[id].flow, dx: bx - ax, dy: by - ay });
        }
      }
    }
  }
  return out;
}

/** The two offsets of a ring, `d` units to either side: a highway's pair of lines. */
function parallels(ring: Float32Array, d: number): [number[], number[]] {
  const left: number[] = [];
  const right: number[] = [];
  const n = ring.length / 2;
  for (let a = 0; a < n; a++) {
    const from = Math.max(a - 2, 0);
    const to = Math.min(a + 2, n - 1);
    const dx = ring[2 * to] - ring[2 * from];
    const dy = ring[2 * to + 1] - ring[2 * from + 1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = (-dy / length) * d;
    const ny = (dx / length) * d;
    left.push(ring[2 * a] + nx, ring[2 * a + 1] + ny);
    right.push(ring[2 * a] - nx, ring[2 * a + 1] - ny);
  }
  return [left, right];
}

/**
 * Draws runs of road: tracks first, then roads, then highways over them, then the bridges. `fade` is the share of its
 * ink a run is drawn at, so a thing that comes in with the zoom comes in smoothly.
 */
export function drawRuns(draw: LandDraw, sink: OpSink, runs: readonly RoadRun[], fade = 1): void {
  const { pen, sheet, hand, mood } = draw;
  if (fade <= 0) return;
  const tolerance = TOLERANCE / sheet.k;
  const bridges: ReturnType<typeof bridgesOf> = [];
  for (const cls of [0, 1, 2] as const) {
    for (const run of runs) {
      if (run.cls !== cls) continue;
      for (const seen of visibleRuns(simplifyLine(run.points, tolerance), sheet)) {
        const ring = sheet.ring(seen, hand.wobble);
        const key = keyAt(seen[0][0], seen[0][1], 33 + cls);
        if (cls === 0) {
          pen.line(ring, false, { id: "track", weight: 1, rgb: mood.trailInk, alpha: 0.9 * fade, dash: hand.pen === "ruled" ? [2.4, 3] : "dots", key });
        } else if (cls === 1) {
          pen.line(ring, false, { id: "road", weight: 2, rgb: mood.trailInk, alpha: 0.88 * fade, breaks: hand.pen !== "ruled", key });
        } else {
          const [left, right] = parallels(ring, 1.2 + 0.7 * sheet.closeness);
          pen.line(left, false, { id: "highway", weight: 2, rgb: mood.trailInk, alpha: 0.92 * fade, key });
          pen.line(right, false, { id: "highway", weight: 2, rgb: mood.trailInk, alpha: 0.92 * fade, key: key + 1 });
        }
        if (cls > 0) bridges.push(...bridgesOf(draw.model, seen));
      }
    }
  }
  pen.flush(sink, "ink");
  for (const b of bridges) {
    const width = riverWidth(b.flow, false, draw.view.width);
    if (width < LEAST_WIDTH) continue;
    const x = sheet.x(b.x);
    const y = sheet.y(b.y);
    const length = Math.sqrt(b.dx * b.dx + b.dy * b.dy) || 1;
    // Along the road, and across it, in units.
    const ux = b.dx / length;
    const uy = b.dy / length;
    const half = width / 2 + 1.3;
    for (const side of [-1, 1]) {
      const px = x + ux * side * 1.2;
      const py = y + uy * side * 1.2;
      pen.tick(px - uy * half, py + ux * half, px + uy * half, py - ux * half, { id: "bridge", weight: 1, rgb: mood.trailInk, alpha: 0.9 * fade, key: keyAt(b.x, b.y, 36 + side) });
    }
  }
  pen.flush(sink, "ink");
}

/** The roads that exist at the year, each class drawn from where it has reached. */
export function drawRoads(draw: LandDraw, sink: OpSink): void {
  const era = landAt(draw.model, draw.growth);
  drawRuns(draw, sink, era.roads.flatMap(roadRuns));
}
