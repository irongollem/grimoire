/*
 * The lines of a land as every view draws them (frames 07 and 08), and as a town takes them. The base land is laid on
 * a node every 2 km, so drawn as it is its rivers run in straight legs and square joins and its coast and lakes show
 * the lattice. Nothing is generated again: each base line is cut fine, its corners rounded, a tributary's last reach
 * turned to meet its river at an angle, and the whole laid through one warp of the plane, keyed by the land's seed and
 * by position alone. One warp for every line and for the height the coast is cut from, so what met still meets: a river
 * its mouth, a track its road, a road its river. The warp dies out round a settlement, so a place never moves off its
 * own ground. There is one such land, so a region, the whole sheet and a town handed down cannot disagree.
 *
 * A course is made from the whole line, never from a window, so a pan cannot move it.
 */
import { stage } from "@/mapwright/lib/hash";
import { inLake } from "@/mapwright/lib/land/lakes";
import { octave } from "@/mapwright/lib/noise";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { smoothstep } from "@/mapwright/lib/land/params";
import { arcLengths, nearestOnSegment, resample } from "@/mapwright/lib/polyline";
import type { LandGrid, LandModel, LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Metres between the points of a shaped line. */
const SPACING = 200;
/** The warp: each octave's wavelength (2^j m) and the metres one unit of its noise moves a point. */
const OCTAVES = [
  [14, 1600],
  [13, 1300],
  [12, 450],
  [11, 260],
  [9, 90],
] as const;
/** The finest octave that ramps out over `FAR` from a settlement, not `WHOLE`: kilometres of offset need the room. */
const BROAD = 13;
const FAR = 4000;
const WARP_X = stage("land.region.warpx");
const WARP_Y = stage("land.region.warpy");
/** Rounds of the fixed point that undoes the warp. */
const UNWARPS = 6;
/** Metres from a settlement within which nothing is warped, and from which the warp is whole. */
const CALM = 300;
const WHOLE = 1800;
/** The side of the cells settlements are found in: no less than `WHOLE`. */
const CELL = 4096;
/** Passes of three-point averaging: the corners of a line are rounded over about `SPACING * sqrt(passes / 2)` metres. */
const RIVER_PASSES = 72;
const SHORE_PASSES = 40;
/** Metres of a tributary's end that are turned into its river, and how far downstream along it they arrive. */
const CONFLUENCE = 1400;
/** The angle a tributary meets its river at, 35 degrees: its cosine and sine. */
const COS_MEET = 0.8191520442889918;
const SIN_MEET = 0.573576436351046;
/** Metres over which a line's direction is read at a confluence. */
const HEADING = 600;
/** A mouth left short of the drawn coast is carried on this far a step, this many times at most. */
const MOUTH_STEP = 100;
const MOUTH_STEPS = 24;

export interface RegionShape {
  /** Where a point of the base land is drawn. */
  warp(x: number, y: number): Point;
  /**
   * The base grid with the nodes under a lake held on land: a lake has its own shore, so a bed below the sea must cut
   * no coast beside it.
   */
  dry: LandGrid;
  /** The base land's height under a drawn point: smooth between its nodes, so its zero is a coast without lattice steps. */
  height(x: number, y: number): number;
  /**
   * The base point drawn at `(x, y)`. `from` leaves out the warp's octaves finer than it: a grid samples only what its
   * nodes can hold, or each node reads the fine noise at random and the coast comes out furred.
   */
  unwarp(x: number, y: number, from?: number): Point;
}

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/**
 * The grid's height through its nodes by Catmull-Rom, clamped to the grid's edge and to the heights of the cell's four
 * corners: unclamped, a steep slope beside flat ground overshoots and digs puddles the land does not have.
 */
export function smoothHeight(grid: LandGrid, x: number, y: number): number {
  const fx = x / grid.step - grid.ix0;
  const fy = y / grid.step - grid.iy0;
  const c = Math.max(0, Math.min(grid.cols - 2, Math.floor(fx)));
  const r = Math.max(0, Math.min(grid.rows - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - c));
  const ty = Math.max(0, Math.min(1, fy - r));
  const at = (cc: number, rr: number): number =>
    grid.height[Math.max(0, Math.min(grid.rows - 1, rr)) * grid.cols + Math.max(0, Math.min(grid.cols - 1, cc))];
  const row = (rr: number): number => cubic(at(c - 1, rr), at(c, rr), at(c + 1, rr), at(c + 2, rr), tx);
  const smooth = cubic(row(r - 1), row(r), row(r + 1), row(r + 2), ty);
  const corners = [at(c, r), at(c + 1, r), at(c, r + 1), at(c + 1, r + 1)];
  return Math.max(Math.min(...corners), Math.min(Math.max(...corners), smooth));
}

/**
 * The lake's own nodes and every below-sea node that joins them without being the sea: a bed reaches a node or so
 * past the drawn ring.
 */
function dried(model: LandModel): LandGrid {
  const { grid, lakes } = model;
  const { cols, rows } = grid;
  const height = grid.height.slice();
  const sea = seaOf(grid);
  const queue: number[] = [];
  const raise = (i: number): void => {
    height[i] = 1;
    queue.push(i);
  };
  for (let i = 0; i < height.length; i++) {
    if (height[i] <= 0 && inLake(lakes, (grid.ix0 + (i % cols)) * grid.step, (grid.iy0 + Math.floor(i / cols)) * grid.step)) raise(i);
  }
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head] % cols;
    const r = Math.floor(queue[head] / cols);
    for (let rr = Math.max(0, r - 1); rr <= Math.min(rows - 1, r + 1); rr++) {
      for (let cc = Math.max(0, c - 1); cc <= Math.min(cols - 1, c + 1); cc++) {
        const i = rr * cols + cc;
        if (height[i] <= 0 && sea[i] === 0) raise(i);
      }
    }
  }
  return { ...grid, height };
}

const shapes = new WeakMap<LandModel, RegionShape>();

export function regionShape(model: LandModel): RegionShape {
  const held = shapes.get(model);
  if (held) return held;
  const near = new Map<number, Point[]>();
  const keyOf = (cx: number, cy: number): number => (cy + 4096) * 8192 + cx + 4096;
  for (const { x, y } of model.settlements) {
    const key = keyOf(Math.floor(x / CELL), Math.floor(y / CELL));
    const list = near.get(key);
    if (list) list.push([x, y]);
    else near.set(key, [[x, y]]);
  }
  /** Metres to the nearest settlement, `FAR` at most. */
  const distance = (x: number, y: number): number => {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    let best = FAR * FAR;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const [sx, sy] of near.get(keyOf(cx + dx, cy + dy)) ?? []) best = Math.min(best, (sx - x) * (sx - x) + (sy - y) * (sy - y));
      }
    }
    return Math.sqrt(best);
  };
  const offset = (x: number, y: number, from = 0): Point => {
    const away = distance(x, y);
    const near = smoothstep(CALM, WHOLE, away);
    const far = smoothstep(CALM, FAR, away);
    let dx = 0;
    let dy = 0;
    if (near > 0) {
      for (const [j, metres] of OCTAVES) {
        if (j < from) continue;
        const k = j >= BROAD ? far : near;
        dx += k * metres * octave(model.seed, WARP_X, x, y, j, true);
        dy += k * metres * octave(model.seed, WARP_Y, x, y, j, true);
      }
    }
    return [dx, dy];
  };
  const unwarp = (x: number, y: number, from = 0): Point => {
    let qx = x;
    let qy = y;
    for (let i = 0; i < UNWARPS; i++) {
      const [dx, dy] = offset(qx, qy, from);
      qx = x - dx;
      qy = y - dy;
    }
    return [qx, qy];
  };
  const dry = dried(model);
  const shape: RegionShape = {
    dry,
    warp(x, y) {
      const [dx, dy] = offset(x, y);
      return [x + dx, y + dy];
    },
    unwarp,
    height(x, y) {
      const [qx, qy] = unwarp(x, y);
      return smoothHeight(dry, qx, qy);
    },
  };
  shapes.set(model, shape);
  return shape;
}

/** Corner rounding by repeated three-point averaging: an open line keeps its ends, a ring goes round. */
function rounded(line: readonly Point[], passes: number, ring: boolean): Point[] {
  let from = line.map(([x, y]): Point => [x, y]);
  let to = line.map(([x, y]): Point => [x, y]);
  const n = line.length;
  for (let pass = 0; pass < passes && n > 2; pass++) {
    for (let i = ring ? 0 : 1; i < (ring ? n : n - 1); i++) {
      const a = from[(i + n - 1) % n];
      const b = from[i];
      const c = from[(i + 1) % n];
      to[i][0] = 0.25 * a[0] + 0.5 * b[0] + 0.25 * c[0];
      to[i][1] = 0.25 * a[1] + 0.5 * b[1] + 0.25 * c[1];
    }
    [from, to] = [to, from];
  }
  return from;
}

/** The point `s` metres along a line, and the value carried there. */
function along(points: readonly Point[], lengths: readonly number[], s: number): { point: Point; segment: number; t: number } {
  let low = 1;
  let high = points.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lengths[mid] < s) low = mid + 1;
    else high = mid;
  }
  const span = lengths[low] - lengths[low - 1];
  const t = span > 0 ? Math.max(0, Math.min(1, (s - lengths[low - 1]) / span)) : 0;
  const a = points[low - 1];
  const b = points[low];
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], segment: low - 1, t };
}

/** The unit way a line runs `s` metres along it, read over `HEADING`. */
function headingAt(points: readonly Point[], lengths: readonly number[], s: number): Point {
  const total = lengths[lengths.length - 1];
  const a = along(points, lengths, Math.max(0, Math.min(total - HEADING, s - HEADING / 2))).point;
  const b = along(points, lengths, Math.min(total, Math.max(HEADING, s + HEADING / 2))).point;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.sqrt(dx * dx + dy * dy) || 1;
  return [dx / length, dy / length];
}

/**
 * The tributary's line with its last reach replaced by a curve that runs on into `river`, a little downstream of where
 * the base has them meet, at `COS_MEET` to its flow. It ends on one of the river's own points.
 */
function confluence(line: readonly Point[], river: readonly Point[]): Point[] {
  const own = arcLengths(line);
  const total = own[own.length - 1];
  const theirs = arcLengths(river);
  const end = line[line.length - 1];
  let meet = 0;
  let best = Infinity;
  for (let i = 0; i < river.length; i++) {
    const d = (river[i][0] - end[0]) * (river[i][0] - end[0]) + (river[i][1] - end[1]) * (river[i][1] - end[1]);
    if (d < best) {
      best = d;
      meet = i;
    }
  }
  const reach = Math.min(CONFLUENCE, total / 2);
  let into = meet;
  while (into < river.length - 1 && theirs[into] < theirs[meet] + reach) into++;
  const from = along(line, own, total - reach);
  const out = headingAt(line, own, total - reach);
  const flow = headingAt(river, theirs, theirs[into]);
  const q = river[into];
  const side = flow[0] * (from.point[1] - q[1]) - flow[1] * (from.point[0] - q[0]) < 0 ? -1 : 1;
  const arrive: Point = [flow[0] * COS_MEET + side * flow[1] * SIN_MEET, -side * flow[0] * SIN_MEET + flow[1] * COS_MEET];
  const chord = Math.sqrt((q[0] - from.point[0]) * (q[0] - from.point[0]) + (q[1] - from.point[1]) * (q[1] - from.point[1]));
  const k = chord / 3;
  const p1: Point = [from.point[0] + out[0] * k, from.point[1] + out[1] * k];
  const p2: Point = [q[0] - arrive[0] * k, q[1] - arrive[1] * k];
  const parts = Math.max(2, Math.ceil(chord / SPACING));
  const head = line.filter((_, i) => own[i] < total - reach);
  const tail: Point[] = [];
  for (let i = 0; i <= parts; i++) {
    const t = i / parts;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    tail.push([
      a * from.point[0] + b * p1[0] + c * p2[0] + d * q[0],
      a * from.point[1] + b * p1[1] + c * p2[1] + d * q[1],
    ]);
  }
  return [...head, ...tail];
}

/** The value of each shaped point: the base line's, read at the same share of its length. */
function carried(base: readonly Point[], values: readonly number[], count: number, nearest: boolean): number[] {
  const lengths = arcLengths(base);
  const total = lengths[lengths.length - 1];
  return Array.from({ length: count }, (_, i) => {
    const { segment, t } = along(base, lengths, (total * i) / (count - 1));
    if (nearest) return values[t < 0.5 ? segment : segment + 1];
    return values[segment] + (values[segment + 1] - values[segment]) * t;
  });
}

/** How far past a drawn shore a river is carried into a lake, and the points of its end that bend to get there. */
const INTO_LAKE = 60;
const BEND_POINTS = 8;

/** Where a river's end at `at` should lie to be in `ring`'s water, or null when it is already. */
export function intoRing(ring: readonly Point[], at: Point): Point | null {
  let inside = false;
  let best = Infinity;
  let near: Point = at;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a[1] > at[1] !== b[1] > at[1] && at[0] < a[0] + ((at[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
    const hit = nearestOnSegment(a, b, at[0], at[1]);
    if (hit.distance < best) {
      best = hit.distance;
      near = [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t];
    }
  }
  if (inside || best === 0) return null;
  const past = (best + INTO_LAKE) / best;
  return [at[0] + (near[0] - at[0]) * past, at[1] + (near[1] - at[1]) * past];
}

/** Moves the end of `line` at `end` (0 or the last index) to `to`, the points by it following less the further they are. */
function bendTo(line: Point[], end: number, to: Point): void {
  const dx = to[0] - line[end][0];
  const dy = to[1] - line[end][1];
  const count = Math.min(BEND_POINTS, line.length - 1);
  for (let k = 0; k < count; k++) {
    const i = end === 0 ? k : end - k;
    const share = 1 - k / count;
    line[i] = [line[i][0] + dx * share, line[i][1] + dy * share];
  }
}

/** Carries a drawn stream that runs into the sea on, the way it was going, until it is over the drawn water. */
export function toSea(line: Point[], shape: RegionShape): void {
  const [ax, ay] = line[Math.max(0, line.length - 4)];
  let [x, y] = line[line.length - 1];
  const dx = x - ax;
  const dy = y - ay;
  const length = Math.sqrt(dx * dx + dy * dy) || 1;
  for (let i = 0; i < MOUTH_STEPS && shape.height(x, y) > 0; i++) {
    x += (dx / length) * MOUTH_STEP;
    y += (dy / length) * MOUTH_STEP;
    line.push([x, y]);
  }
}

/**
 * Every river's line, shaped: rounded, turned into the one it joins, warped, and carried on to the coast and the lake
 * shores as they are drawn (`shores`, by lake id).
 */
function rivers(model: LandModel, shape: RegionShape, shores: ReadonlyMap<string, readonly Point[]>): Point[][] {
  const plain = new Map<string, Point[]>();
  const byId = new Map(model.rivers.map((river) => [river.id, river]));
  const smoothed = (river: LandRiver): Point[] => {
    let line = plain.get(river.id);
    if (!line) {
      line = rounded(resample(river.points, SPACING), RIVER_PASSES, false);
      const into = river.joins === undefined ? undefined : byId.get(river.joins);
      if (into && into !== river && line.length > 2) line = confluence(line, smoothed(into));
      plain.set(river.id, line);
    }
    return line;
  };
  return model.rivers.map((river) => {
    if (river.points.length < 2) return river.points;
    const line = smoothed(river).map(([x, y]) => shape.warp(x, y));
    if (river.sea) toSea(line, shape);
    // Rounding a lake's shore moves it off the river's end.
    const into = river.lake === undefined ? undefined : shores.get(river.lake);
    const mouth = into && intoRing(into, line[line.length - 1]);
    if (mouth) bendTo(line, line.length - 1, mouth);
    const out = river.from === undefined ? undefined : shores.get(river.from);
    const spill = out && intoRing(out, line[0]);
    if (spill) bendTo(line, 0, spill);
    return line;
  });
}

interface Shaped {
  rivers: Point[][];
  lakes: { ring: Point[]; islands: Point[][] }[];
  roads: Point[][];
  borders: Point[][];
  shoals: Point[][][];
}

const lines = new WeakMap<LandModel, Shaped>();
const models = new WeakMap<LandModel, LandModel>();

function shaped(model: LandModel): Shaped {
  let held = lines.get(model);
  if (held) return held;
  const shape = regionShape(model);
  const warped = (line: readonly Point[]): Point[] => line.map(([x, y]) => shape.warp(x, y));
  const open = (line: readonly Point[]): Point[] => (line.length < 2 ? [...line] : warped(resample(line, SPACING)));
  const ring = (points: readonly Point[]): Point[] => {
    const cut = resample([...points, points[0]], SPACING).slice(0, -1);
    return warped(rounded(cut, SHORE_PASSES, true));
  };
  const lakes = model.lakes.map((lake) => ({ ring: ring(lake.ring), islands: lake.islands.map(ring) }));
  held = {
    rivers: rivers(model, shape, new Map(model.lakes.map((lake, i) => [lake.id, lakes[i].ring]))),
    lakes,
    roads: model.roads.map((road) => open(road.points)),
    borders: model.borders.map((border) => open(border.points)),
    shoals: model.shoals.map((level) => level.map(open)),
  };
  lines.set(model, held);
  return held;
}

/**
 * The land with its lines as it is drawn: the same rivers, lakes, roads and borders by id, over the same grid, places
 * and names. Made once a land and never written to.
 */
export function regionModel(model: LandModel): LandModel {
  const held = models.get(model);
  if (held) return held;
  const lines = shaped(model);
  const out: LandModel = {
    ...model,
    rivers: model.rivers.map((river, i) => {
      const line = lines.rivers[i];
      if (river.points.length < 2) return river;
      return { ...river, points: line, flow: carried(river.points, river.flow, line.length, false) };
    }),
    lakes: model.lakes.map((lake, i) => ({ ...lake, ring: lines.lakes[i].ring, islands: lines.lakes[i].islands })),
    roads: model.roads.map((road, i) => {
      const line = lines.roads[i];
      if (road.points.length < 2) return road;
      return { ...road, points: line, since: carried(road.points, road.since, line.length, true) };
    }),
    borders: model.borders.map((border, i) => (border.points.length < 2 ? border : { ...border, points: lines.borders[i] })),
    shoals: lines.shoals,
  };
  models.set(model, out);
  // A drawn land is its own drawing: shaping it again would move every line twice.
  models.set(out, out);
  return out;
}
