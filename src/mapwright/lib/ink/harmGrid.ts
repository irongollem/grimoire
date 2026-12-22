/*
 * The lattice the fire and the flood are worked out on (#1456 M3b), and the shapes read off the fields: a window of
 * the town's height lattice, lines and water filed on it, a cheapest-first spread over it, a painted scar's
 * distance, and the rings round a field. Nothing here knows fire from flood.
 */
import { waterTest } from "@/mapwright/lib/ink/declineLand";
import { Heap } from "@/mapwright/lib/heap";
import { contourLines, smoothLine } from "@/mapwright/lib/land/coast";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { pointInRing, ringArea } from "@/mapwright/lib/town/geom";
import type { Grid, TownModel } from "@/mapwright/public/town";
import type { Point, Rect, Scar } from "@/mapwright/public/types";

/** A window of a model's height lattice: node (c, r) stands at (x0 + c * step, y0 + r * step), node i = r * cols + c. */
export interface Lattice {
  x0: number;
  y0: number;
  step: number;
  cols: number;
  rows: number;
}

export const nodeX = (lat: Lattice, i: number) => lat.x0 + (i % lat.cols) * lat.step;
export const nodeY = (lat: Lattice, i: number) => lat.y0 + Math.floor(i / lat.cols) * lat.step;

const clampTo = (value: number, max: number) => Math.max(0, Math.min(max, value));

/** The nodes of `grid` that cover `box`, never past the grid's own edge. */
export function windowOf(grid: Grid, box: Rect): Lattice {
  const { step } = grid;
  const c0 = clampTo(Math.floor((box.x0 - grid.x0) / step), grid.cols - 1);
  const r0 = clampTo(Math.floor((box.y0 - grid.y0) / step), grid.rows - 1);
  const c1 = clampTo(Math.ceil((box.x1 - grid.x0) / step), grid.cols - 1);
  const r1 = clampTo(Math.ceil((box.y1 - grid.y0) / step), grid.rows - 1);
  return { x0: grid.x0 + c0 * step, y0: grid.y0 + r0 * step, step, cols: c1 - c0 + 1, rows: r1 - r0 + 1 };
}

/** The node nearest a place, or -1 off the window. */
export function nodeAt(lat: Lattice, x: number, y: number): number {
  const c = Math.round((x - lat.x0) / lat.step);
  const r = Math.round((y - lat.y0) / lat.step);
  return c < 0 || r < 0 || c >= lat.cols || r >= lat.rows ? -1 : r * lat.cols + c;
}

/**
 * Every node a line passes, as a run joined edge to edge: where a step changes both column and row, a shared
 * neighbour is filed too, so a spread that may go cornerwise cannot slip between two nodes of a river or a wall.
 */
export function traceLine(lat: Lattice, points: readonly Point[], mark: (i: number) => void): void {
  const sample = Math.min(6, lat.step / 3);
  let last = -1;
  const visit = (x: number, y: number) => {
    const i = nodeAt(lat, x, y);
    if (i === last) return;
    if (i >= 0) {
      mark(i);
      if (last >= 0 && i % lat.cols !== last % lat.cols && Math.floor(i / lat.cols) !== Math.floor(last / lat.cols)) {
        mark(Math.floor(last / lat.cols) * lat.cols + (i % lat.cols));
      }
    }
    last = i;
  };
  for (let s = 0; s + 1 < points.length; s++) {
    const [ax, ay] = points[s];
    const [bx, by] = points[s + 1];
    const parts = Math.max(1, Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / sample));
    for (let p = 0; p <= parts; p++) visit(ax + ((bx - ax) * p) / parts, ay + ((by - ay) * p) / parts);
  }
}

/** 1 where a node is in water: inside a water body, or on a river's course (which can be narrower than the lattice). */
export function waterNodes(model: TownModel, lat: Lattice): Uint8Array {
  const out = new Uint8Array(lat.cols * lat.rows);
  const inside = waterTest(model.water.flatMap((body) => body.area));
  for (let i = 0; i < out.length; i++) if (inside(nodeX(lat, i), nodeY(lat, i))) out[i] = 1;
  for (const body of model.water) if (body.course) traceLine(lat, body.course.points, (i) => (out[i] = 1));
  return out;
}

const DIAGONAL = Math.sqrt(2);
const AROUND: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** The up to eight neighbours of a node, with the distance to each in metres. */
export function neighbours(lat: Lattice, i: number, visit: (to: number, length: number) => void): void {
  const c = i % lat.cols;
  const r = (i - c) / lat.cols;
  for (const [dc, dr] of AROUND) {
    if (c + dc < 0 || r + dr < 0 || c + dc >= lat.cols || r + dr >= lat.rows) continue;
    visit(i + dr * lat.cols + dc, dc && dr ? lat.step * DIAGONAL : lat.step);
  }
}

/**
 * Cheapest first from the seeds (whose `cost` is already set; every other node's is Infinity). `reach` says what
 * a neighbour would cost through this node; `won` hears which node a cheaper way came from.
 */
export function spread(
  lat: Lattice,
  cost: Float64Array,
  seeds: readonly number[],
  reach: (from: number, to: number, length: number) => number,
  won?: (from: number, to: number) => void,
): void {
  const open = new Heap<{ cost: number; i: number }>((a, b) => a.cost < b.cost || (a.cost === b.cost && a.i < b.i));
  for (const i of seeds) open.push({ cost: cost[i], i });
  for (let next = open.pop(); next; next = open.pop()) {
    const from = next.i;
    if (next.cost > cost[from]) continue;
    neighbours(lat, from, (to, length) => {
      const through = reach(from, to, length);
      if (through >= cost[to]) return;
      cost[to] = through;
      won?.(from, to);
      open.push({ cost: through, i: to });
    });
  }
}

/**
 * The field between the nodes round a place; undefined off the window. Nodes marked `apart` (a river, a wall) are
 * left out where any other is near, so a barrier's own value does not leak onto its banks.
 */
export function between(lat: Lattice, values: Float64Array, x: number, y: number, apart?: Uint8Array): number | undefined {
  const gx = (x - lat.x0) / lat.step;
  const gy = (y - lat.y0) / lat.step;
  if (gx < 0 || gy < 0 || gx > lat.cols - 1 || gy > lat.rows - 1) return undefined;
  const c = Math.min(lat.cols - 2, Math.floor(gx));
  const r = Math.min(lat.rows - 2, Math.floor(gy));
  if (c < 0 || r < 0) return values[nodeAt(lat, x, y)];
  const fx = gx - c;
  const fy = gy - r;
  let sum = 0;
  let weight = 0;
  let least = Infinity;
  for (let k = 0; k < 4; k++) {
    const i = (r + (k >> 1)) * lat.cols + c + (k & 1);
    least = Math.min(least, values[i]);
    if (apart?.[i]) continue;
    const w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy);
    sum += w * values[i];
    weight += w;
  }
  return weight > 0 ? sum / weight : least;
}

/** The distance from a place to a scar's paths where it is within `far`, else Infinity. */
export function scarDistance(scar: Scar, far: number): (x: number, y: number) => number {
  const segments: { a: Point; b: Point; x0: number; y0: number; x1: number; y1: number }[] = [];
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const path of scar.paths) {
    for (let i = 0; i < Math.max(1, path.length - 1); i++) {
      const a = path[i];
      const b = path[i + 1] ?? a;
      if (!a) continue;
      const s = { a, b, x0: Math.min(a[0], b[0]) - far, y0: Math.min(a[1], b[1]) - far, x1: Math.max(a[0], b[0]) + far, y1: Math.max(a[1], b[1]) + far };
      segments.push(s);
      box.x0 = Math.min(box.x0, s.x0);
      box.y0 = Math.min(box.y0, s.y0);
      box.x1 = Math.max(box.x1, s.x1);
      box.y1 = Math.max(box.y1, s.y1);
    }
  }
  return (x, y) => {
    let best = Infinity;
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return best;
    for (const s of segments) {
      if (x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) continue;
      best = Math.min(best, nearestOnSegment(s.a, s.b, x, y).distance);
    }
    return best <= far ? best : Infinity;
  };
}

/** Metres past the asked rect that a field is read, so a shape's edge is never the sheet's. */
const RING_MARGIN = 64;

/** A field read over a rect: sampled once, however many levels are then traced in it. */
export interface Sampled {
  cols: number;
  rows: number;
  step: number;
  ix0: number;
  iy0: number;
  values: Float32Array;
}

export function sample(rect: Rect, field: (x: number, y: number) => number): Sampled {
  const step = Math.max(2, (rect.x1 - rect.x0) / 400);
  // Nodes on whole multiples of the step, so a pan reads the same places.
  const ix0 = Math.floor((rect.x0 - RING_MARGIN) / step);
  const iy0 = Math.floor((rect.y0 - RING_MARGIN) / step);
  const cols = Math.ceil((rect.x1 + RING_MARGIN) / step) - ix0 + 1;
  const rows = Math.ceil((rect.y1 + RING_MARGIN) / step) - iy0 + 1;
  // The outermost nodes stay at 0, so every line closes.
  const values = new Float32Array(cols * rows);
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) values[r * cols + c] = field((ix0 + c) * step, (iy0 + r) * step);
  }
  return { cols, rows, step, ix0, iy0, values };
}

/**
 * The closed rings round where the sampled field is above `level`. The canvas fills non-zero, so each ring is
 * wound by how deep it lies: an island in a flood runs the other way from the flood round it and stays unfilled.
 */
export function ringsOf(sampled: Sampled, level: number): Point[][] {
  const rings = contourLines(sampled, sampled.values, level).map((line) => smoothLine(line, 2));
  const boxes = rings.map((ring) => {
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const [x, y] of ring) {
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
    return box;
  });
  return rings.map((ring, i) => {
    const [x, y] = ring[0];
    let depth = 0;
    for (let j = 0; j < rings.length; j++) {
      const box = boxes[j];
      if (j !== i && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1 && pointInRing(rings[j], x, y)) depth++;
    }
    return ringArea(ring) > 0 === (depth % 2 === 0) ? ring : [...ring].reverse();
  });
}
