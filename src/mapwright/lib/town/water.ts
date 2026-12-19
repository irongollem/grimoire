/*
 * The water a town model carries: one river body per course, and one body for each other stretch of wet ground
 * in the sampled height window (brushed water, lakes of the noise and of wet land, the sea), each with its
 * shores and the rings to fill. Also the segment grid that ground.ts and this file use to find the nearest
 * course without scanning every segment.
 */
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { Course } from "@/mapwright/lib/strokes";
import type { TerrainWindow } from "@/mapwright/lib/terrain";
import { pointInRing, ringArea } from "@/mapwright/lib/town/geom";
import { clamp, idAt } from "@/mapwright/lib/town/params";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point, Rect, Stroke } from "@/mapwright/public/types";

/** A contour point this close to a river's bank is that river's shore, not a lake's. */
export const BANK_MARGIN = 8;
/** Segments under one box. */
const RUN = 16;
/** Metres across a cell of the candidate lists in the course index. */
const CELL = 32;
const CELL_LIMIT = 100000;
/** Square metres: a wet patch of the noise smaller than this is a puddle, not a lake. */
const MIN_LAKE = 1500;
/** The kernel feathers a stroke a quarter of its radius past the edge, so its water can reach that far. */
const PAINT_REACH = 1.25;
/** Metres between the nodes a river's outline is traced on: its narrowest half-width, within these. */
const FINEST_TRACE = 0.5;
const COARSEST_TRACE = 4;
/** Nodes a lake reaches into the wet fringe of a river, so that no dry seam is filled between them. */
const FRINGE = 2;

interface Segment {
  a: Point;
  b: Point;
  halfA: number;
  halfB: number;
}

interface Box {
  from: number;
  to: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The widest half-width inside. */
  half: number;
}

export interface CourseIndex {
  /**
   * The least of distance minus half-width over every segment, and where it was found (a tie takes the earlier
   * segment). Infinity and null with no courses.
   */
  nearest(x: number, y: number): { gap: number; a: Point | null; b: Point | null };
}

export function indexCourses(courses: readonly Course[]): CourseIndex {
  const segments: Segment[] = [];
  for (const { points, halfWidth } of courses) {
    for (let i = 1; i < points.length; i++) {
      segments.push({ a: points[i - 1], b: points[i], halfA: halfWidth[i - 1], halfB: halfWidth[i] });
    }
  }
  // Boxes round runs of segments: a query far from the river costs one test a box, however far it is.
  const boxes: Box[] = [];
  for (let from = 0; from < segments.length; from += RUN) {
    const to = Math.min(segments.length, from + RUN);
    const box: Box = { from, to, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, half: 0 };
    for (const { a, b, halfA, halfB } of segments.slice(from, to)) {
      box.x0 = Math.min(box.x0, a[0], b[0]);
      box.y0 = Math.min(box.y0, a[1], b[1]);
      box.x1 = Math.max(box.x1, a[0], b[0]);
      box.y1 = Math.max(box.y1, a[1], b[1]);
      box.half = Math.max(box.half, halfA, halfB);
    }
    boxes.push(box);
  }
  /** No segment in the box can have a smaller gap than this. */
  const floor = (box: Box, x: number, y: number) => {
    const dx = Math.max(0, box.x0 - x, x - box.x1);
    const dy = Math.max(0, box.y0 - y, y - box.y1);
    return Math.sqrt(dx * dx + dy * dy) - box.half;
  };
  const floors = new Float64Array(boxes.length);

  // The running answer of one query: kept out here so that no closure is made for each of the many queries.
  let gap = Infinity;
  let found = -1;
  /** One box's segments, nearest wins, a tie goes to the earlier segment. Hot loop: no object a segment. */
  function scan(box: Box, x: number, y: number): void {
    for (let index = box.from; index < box.to; index++) {
      const { a, b, halfA, halfB } = segments[index];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const lengthSq = dx * dx + dy * dy;
      const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq)) : 0;
      const ex = x - (a[0] + t * dx);
      const ey = y - (a[1] + t * dy);
      const value = Math.sqrt(ex * ex + ey * ey) - (halfA + t * (halfB - halfA));
      if (value < gap || (value === gap && index < found)) {
        gap = value;
        found = index;
      }
    }
  }

  /** The nearest segment among the given boxes (all of them for null). */
  function scanBoxes(x: number, y: number, only: ArrayLike<number> | null) {
    gap = Infinity;
    found = -1;
    // The most promising box first, so that it bounds the others out.
    const count = only ? only.length : boxes.length;
    let first = -1;
    for (let i = 0; i < count; i++) {
      floors[i] = floor(boxes[only ? only[i] : i], x, y);
      if (first < 0 || floors[i] < floors[first]) first = i;
    }
    if (first >= 0) scan(boxes[only ? only[first] : first], x, y);
    for (let i = 0; i < count; i++) {
      if (i !== first && floors[i] <= gap) scan(boxes[only ? only[i] : i], x, y);
    }
    const segment = found < 0 ? null : segments[found];
    return { gap, a: segment ? segment.a : null, b: segment ? segment.b : null };
  }

  // How fast the gap can change per metre moved: the distance moves at 1, the half-width at its own slope.
  let slope = 0;
  for (const { a, b, halfA, halfB } of segments) {
    const length = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
    slope = Math.max(slope, length > 0 ? Math.abs(halfB - halfA) / length : 0);
  }
  const lipschitz = 1 + slope;
  const half = CELL / 2;
  // Per cell, the boxes that can hold the answer for any point in it: the others are further than the gap
  // already found at the cell's middle plus all the cell can move it. The answer is the same as scanning them
  // all, only without the boxes that could not win.
  const candidates = new Map<number, Int32Array>();
  const candidatesFor = (x: number, y: number): Int32Array | null => {
    const column = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    if (Math.abs(column) > CELL_LIMIT || Math.abs(row) > CELL_LIMIT) return null;
    const key = (column + CELL_LIMIT) * (2 * CELL_LIMIT + 1) + row + CELL_LIMIT;
    let list = candidates.get(key);
    if (!list) {
      const mx = column * CELL + half;
      const my = row * CELL + half;
      const reach = scanBoxes(mx, my, null).gap + lipschitz * half * Math.SQRT2 + 1e-6;
      const kept: number[] = [];
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        const dx = Math.max(0, box.x0 - column * CELL - CELL, column * CELL - box.x1);
        const dy = Math.max(0, box.y0 - row * CELL - CELL, row * CELL - box.y1);
        if (Math.sqrt(dx * dx + dy * dy) - box.half <= reach) kept.push(i);
      }
      list = Int32Array.from(kept);
      candidates.set(key, list);
    }
    return list;
  };

  return {
    nearest(x, y) {
      return boxes.length === 0 ? scanBoxes(x, y, null) : scanBoxes(x, y, candidatesFor(x, y));
    },
  };
}

/** To a tenth of a metre; adding 0 turns -0 into 0, which JSON would not keep. */
function tidy(value: number): number {
  return Math.round(value * 10) / 10 + 0;
}

function tidyPoint([x, y]: Point): Point {
  return [tidy(x), tidy(y)];
}

/** The line `side` half-widths to one side of a course. */
function bank({ points, halfWidth }: Course, side: 1 | -1): Point[] {
  return points.map(([x, y], i): Point => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(points.length - 1, i + 1)];
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.sqrt(dx * dx + dy * dy);
    const reach = length > 0 ? (side * halfWidth[i]) / length : 0;
    return tidyPoint([x - dy * reach, y + dx * reach]);
  });
}

/** Whether the DM's water brush reaches a point, give or take `slack` metres. */
function paintedAt(painted: readonly Stroke[], x: number, y: number, slack: number): boolean {
  return painted.some((stroke) =>
    stroke.paths.some((path) => nearestOnPolyline(path, x, y).distance <= stroke.radius * PAINT_REACH + slack),
  );
}

/**
 * Raises to the water level, in place, every wet patch under MIN_LAKE that the DM did not paint. Nodes by a
 * river are the river's and count toward no patch. A patch is its nodes, corners included.
 */
export function drainPuddles(window: TerrainWindow, courses: readonly Course[], painted: readonly Stroke[]): void {
  const { cols, rows, ix0, iy0, step } = window;
  const height = window.channels.height;
  if (!height) throw new Error("Puddles need the window's height.");
  const rivers = indexCourses(courses);
  const x = (at: number) => (ix0 + (at % cols)) * step;
  const y = (at: number) => (iy0 + Math.floor(at / cols)) * step;
  const still = (at: number) => height[at] < 0 && rivers.nearest(x(at), y(at)).gap > BANK_MARGIN;
  const seen = new Uint8Array(cols * rows);

  for (let start = 0; start < cols * rows; start++) {
    if (seen[start] || !still(start)) continue;
    seen[start] = 1;
    const patch = [start];
    // The patch grows while it is walked.
    for (let i = 0; i < patch.length; i++) {
      const c = patch[i] % cols;
      const r = Math.floor(patch[i] / cols);
      for (let j = Math.max(0, r - 1); j <= Math.min(rows - 1, r + 1); j++) {
        for (let k = Math.max(0, c - 1); k <= Math.min(cols - 1, c + 1); k++) {
          const next = j * cols + k;
          if (seen[next] || !still(next)) continue;
          seen[next] = 1;
          patch.push(next);
        }
      }
    }
    if (patch.length * step * step >= MIN_LAKE) continue;
    if (patch.some((at) => paintedAt(painted, x(at), y(at), 0))) continue;
    for (const at of patch) height[at] = 0;
  }
}

/** A lattice to trace water on: node (c, r) is at (x0 + c * step, y0 + r * step), wet where `value` is below 0. */
interface Lattice {
  x0: number;
  y0: number;
  step: number;
  /** The last column and row; nodes run from -1 to one past these. */
  cols: number;
  rows: number;
  value(c: number, r: number): number;
}

/**
 * Marching squares at 0 over the given cells, stitched into closed rings (without a repeated point). The caller
 * gives a dry border, so that every line closes.
 */
function trace(lattice: Lattice, cells: Iterable<[c: number, r: number]>): Point[][] {
  const { x0, y0, step, value } = lattice;
  const stride = lattice.cols + 3;

  /** A crossed lattice edge is keyed by its first node and its direction: 0 east, 1 south. */
  const points = new Map<number, Point>();
  const links = new Map<number, number[]>();
  const cross = (c: number, r: number, south: 0 | 1): number => {
    const key = ((r + 1) * stride + c + 1) * 2 + south;
    if (!points.has(key)) {
      const h0 = value(c, r);
      const h1 = value(c + 1 - south, r + south);
      const t = h0 / (h0 - h1);
      points.set(key, [x0 + (c + (south ? 0 : t)) * step, y0 + (r + (south ? t : 0)) * step]);
    }
    return key;
  };
  const link = (from: number, to: number): void => {
    for (const [a, b] of [
      [from, to],
      [to, from],
    ]) {
      const list = links.get(a);
      if (list) list.push(b);
      else links.set(a, [b]);
    }
  };

  for (const [c, r] of cells) {
    const h = [value(c, r), value(c + 1, r), value(c + 1, r + 1), value(c, r + 1)];
    const wet = h.map((height) => height < 0);
    const crossed: number[] = [];
    // North, east, south, west: edge i joins corner i to corner i + 1.
    if (wet[0] !== wet[1]) crossed.push(cross(c, r, 0));
    if (wet[1] !== wet[2]) crossed.push(cross(c + 1, r, 1));
    if (wet[2] !== wet[3]) crossed.push(cross(c, r + 1, 0));
    if (wet[3] !== wet[0]) crossed.push(cross(c, r, 1));
    if (crossed.length === 2) link(crossed[0], crossed[1]);
    else if (crossed.length === 4) {
      // A saddle: the middle says which pair of corners is joined.
      const middleWet = h[0] + h[1] + h[2] + h[3] < 0;
      const [north, east, south, west] = crossed;
      if (middleWet === wet[0]) {
        link(north, east);
        link(south, west);
      } else {
        link(west, north);
        link(east, south);
      }
    }
  }

  const seen = new Set<number>();
  const out: Point[][] = [];
  for (const start of [...links.keys()].sort((a, b) => a - b)) {
    if (seen.has(start)) continue;
    const ring: Point[] = [];
    for (let at: number | undefined = start; at !== undefined; at = links.get(at)?.find((key) => !seen.has(key))) {
      seen.add(at);
      ring.push(points.get(at) as Point);
    }
    out.push(ring);
  }
  return out;
}

/** The part of a ring inside the box (Sutherland-Hodgman), tidied and closed; null when nothing is left. */
function clipRing(ring: readonly Point[], { x0, y0, x1, y1 }: Rect): Point[] | null {
  let current: readonly Point[] = ring;
  for (const [axis, limit, sign] of [
    [0, x0, 1],
    [0, x1, -1],
    [1, y0, 1],
    [1, y1, -1],
  ] as const) {
    const next: Point[] = [];
    for (let i = 0; i < current.length; i++) {
      const a = current[(i + current.length - 1) % current.length];
      const b = current[i];
      const inA = sign * (a[axis] - limit) >= 0;
      const inB = sign * (b[axis] - limit) >= 0;
      if (inA !== inB) {
        const t = (limit - a[axis]) / (b[axis] - a[axis]);
        next.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      if (inB) next.push(b);
    }
    current = next;
  }
  const out: Point[] = [];
  for (const point of current) {
    const [x, y] = tidyPoint(point);
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  }
  while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out.length < 3 ? null : [...out, [out[0][0], out[0][1]]];
}

function clipRings(rings: readonly Point[][], bounds: Rect): Point[][] {
  return rings.flatMap((ring) => {
    const clipped = clipRing(ring, bounds);
    return clipped ? [clipped] : [];
  });
}

/**
 * Everywhere within the course's half-width, islands as rings of their own. Traced from the distance to the
 * course, not from its two banks, which cross themselves inside a tight bend.
 */
function riverArea(course: Course, bounds: Rect): Point[][] {
  const { points, halfWidth } = course;
  const narrowest = halfWidth.reduce((least, half) => Math.min(least, half), Infinity);
  const step = clamp(Math.floor(narrowest * 2) / 2, FINEST_TRACE, COARSEST_TRACE);
  const cols = Math.ceil((bounds.x1 - bounds.x0) / step);
  const rows = Math.ceil((bounds.y1 - bounds.y0) / step);
  const stride = cols + 3;
  const index = indexCourses([course]);
  const known = new Map<number, number>();
  const value = (c: number, r: number): number => {
    if (c < 0 || r < 0 || c > cols || r > rows) return 1;
    const key = (r + 1) * stride + c + 1;
    let gap = known.get(key);
    if (gap === undefined) {
      gap = index.nearest(bounds.x0 + c * step, bounds.y0 + r * step).gap;
      known.set(key, gap);
    }
    return gap;
  };

  // Only the cells a segment's water can reach.
  const cells = new Map<number, [number, number]>();
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const reach = Math.max(halfWidth[i - 1], halfWidth[i]) + step;
    const fromC = Math.max(-1, Math.floor((Math.min(ax, bx) - reach - bounds.x0) / step));
    const toC = Math.min(cols, Math.floor((Math.max(ax, bx) + reach - bounds.x0) / step));
    const fromR = Math.max(-1, Math.floor((Math.min(ay, by) - reach - bounds.y0) / step));
    const toR = Math.min(rows, Math.floor((Math.max(ay, by) + reach - bounds.y0) / step));
    for (let r = fromR; r <= toR; r++) {
      for (let c = fromC; c <= toC; c++) cells.set((r + 1) * stride + c + 1, [c, r]);
    }
  }

  const rings = trace({ x0: bounds.x0, y0: bounds.y0, step, cols, rows, value }, cells.values());
  return clipRings(rings, bounds);
}

/**
 * The outlines of the wet ground that is no river's: whole shores, also where they run beside a river. A wet
 * node within BANK_MARGIN of a river is the river's, but for the FRINGE nodes a lake reaches into it.
 */
function stillRings(window: TerrainWindow, index: CourseIndex): Point[][] {
  const { cols, rows, ix0, iy0, step } = window;
  const height = window.channels.height;
  if (!height) throw new Error("Shores need the window's height.");
  const gap = (at: number) => index.nearest((ix0 + (at % cols)) * step, (iy0 + Math.floor(at / cols)) * step).gap;

  const lake = new Uint8Array(cols * rows);
  let edge: number[] = [];
  for (let at = 0; at < cols * rows; at++) {
    if (height[at] < 0 && gap(at) > BANK_MARGIN) {
      lake[at] = 1;
      edge.push(at);
    }
  }
  for (let ring = 0; ring < FRINGE; ring++) {
    const grown: number[] = [];
    for (const at of edge) {
      const c = at % cols;
      const r = Math.floor(at / cols);
      for (let j = Math.max(0, r - 1); j <= Math.min(rows - 1, r + 1); j++) {
        for (let k = Math.max(0, c - 1); k <= Math.min(cols - 1, c + 1); k++) {
          const next = j * cols + k;
          if (lake[next] || !(height[next] < 0) || gap(next) <= -step) continue;
          lake[next] = 1;
          grown.push(next);
        }
      }
    }
    edge = grown;
  }

  const value = (c: number, r: number): number => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return 1;
    const at = r * cols + c;
    return lake[at] || height[at] >= 0 ? height[at] : 1;
  };
  const cells: [number, number][] = [];
  for (let r = -1; r < rows; r++) for (let c = -1; c < cols; c++) cells.push([c, r]);
  return trace({ x0: ix0 * step, y0: iy0 * step, step, cols: cols - 1, rows: rows - 1, value }, cells);
}

/** Each outer ring with the islands directly inside it. A pond on an island is an outer ring again. */
function withIslands(rings: readonly Point[][]): Point[][][] {
  const inside = rings.map((ring, i) =>
    rings.flatMap((other, j) => (i !== j && pointInRing(other, ring[0][0], ring[0][1]) ? [j] : [])),
  );
  return rings.flatMap((ring, i) => {
    if (inside[i].length % 2 === 1) return [];
    const islands = rings.filter((_, j) => inside[j].length === inside[i].length + 1 && inside[j].includes(i));
    return [[ring, ...islands]];
  });
}

/** The stretches of a ring that are shore: not where it is `cut`. */
function stretches(ring: readonly Point[], cut: (x: number, y: number) => boolean): Point[][] {
  const cuts = ring.map(([x, y]) => cut(x, y));
  const first = cuts.indexOf(true);
  if (first < 0) return [[...ring, ring[0]]];
  const out: Point[][] = [];
  let run: Point[] = [];
  // Turned to start on a cut, so no stretch is broken at an arbitrary seam.
  for (let n = 1; n <= ring.length; n++) {
    const i = (first + n) % ring.length;
    if (!cuts[i]) run.push(ring[i]);
    else if (run.length > 0) {
      out.push(run);
      run = [];
    }
  }
  return out;
}

export function waterBodies(input: {
  courses: readonly Course[];
  window: TerrainWindow;
  /** The sheet: what `area` is clipped to. */
  bounds: Rect;
  proposedIds: ReadonlySet<string>;
  siteIds: ReadonlySet<string>;
  /** Null without a coast. Water that runs off the window on its sea side is the sea. */
  seaward: ((x: number, y: number) => boolean) | null;
  /** The water on that side is a lake. */
  inland?: boolean;
  /** The DM's water strokes: a shore they reach is a painted lake. */
  painted: readonly Stroke[];
}): WaterBody[] {
  const { courses, window, bounds, proposedIds, siteIds, seaward, painted } = input;
  const taken = new Set<string>();
  const unique = (id: string): string => {
    let out = id;
    for (let n = 2; taken.has(out); n++) out = `${id}-${n}`;
    taken.add(out);
    return out;
  };

  const rivers = courses.map((course): WaterBody => {
    const [x, y] = course.points[0];
    const source = siteIds.has(course.strokeId) ? "site" : proposedIds.has(course.strokeId) ? "seed" : "brush";
    return {
      id: unique(idAt("river-", x, y)),
      kind: "river",
      source,
      course: { points: course.points.map(tidyPoint), halfWidth: course.halfWidth.map(tidy) },
      banks: [bank(course, -1), bank(course, 1)],
      area: riverArea(course, bounds),
    };
  });

  const index = indexCourses(courses);
  const { cols, rows, ix0, iy0, step } = window;
  /** Beyond the window: the dry border the rings were closed with. */
  const beyond = (x: number, y: number) =>
    x < ix0 * step || x > (ix0 + cols - 1) * step || y < iy0 * step || y > (iy0 + rows - 1) * step;
  const still = withIslands(stillRings(window, index)).flatMap((rings): WaterBody[] => {
    const area = clipRings(rings, bounds);
    if (area.length === 0) return [];
    const banks = rings
      .flatMap((ring) => stretches(ring, (x, y) => beyond(x, y) || index.nearest(x, y).gap <= BANK_MARGIN))
      .filter((line) => line.length >= 4);
    // A sliver with no shore worth the name. Water with no shore on the sheet at all is large.
    if (banks.length === 0 && Math.abs(ringArea(area[0])) < MIN_LAKE) return [];
    // The open sea runs off the window; a small lake of the recipe's own lies whole inside it.
    const given = seaward !== null && rings[0].some(([x, y]) => (input.inland || beyond(x, y)) && seaward(x, y));
    const sea = given && !input.inland;
    const kind = sea ? "sea" : "lake";
    // A shore point lies up to a node beyond the last wet one.
    const brushed = !given && rings[0].some(([x, y]) => paintedAt(painted, x, y, step));
    const [x, y] = banks.length > 0 ? banks[0][0] : area[0][0];
    return [
      {
        id: unique(idAt(`${kind}-`, x, y)),
        kind,
        source: given ? "site" : brushed ? "brush" : "seed",
        course: null,
        banks: banks.map((line) => line.map(tidyPoint)),
        area,
      },
    ];
  });

  return [...rivers, ...still];
}
