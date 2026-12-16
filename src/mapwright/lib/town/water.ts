/*
 * The water a town model carries: one river body per course, and the shores of whatever else is wet in the
 * sampled height window (brushed water, lakes of the noise, the sea of a site's coast). Also the segment grid
 * that ground.ts and this file use to find the nearest course without scanning every segment.
 */
import { nearestOnPolyline, nearestOnSegment } from "@/mapwright/lib/polyline";
import type { Course } from "@/mapwright/lib/strokes";
import type { TerrainWindow } from "@/mapwright/lib/terrain";
import { idAt } from "@/mapwright/lib/town/params";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point, Stroke } from "@/mapwright/public/types";

/** In `siteIds` when the site has a coast: shores that run off the window are then the sea's. */
export const SITE_COAST_ID = "site-coast";

/** A contour point this close to a river's bank is that river's shore, not a lake's. */
export const BANK_MARGIN = 8;
/** Segments under one box. */
const RUN = 16;
/** Square metres: a wet patch of the noise smaller than this is a puddle, not a lake. */
const MIN_LAKE = 1500;
/** The kernel feathers a stroke a quarter of its radius past the edge, so its water can reach that far. */
const PAINT_REACH = 1.25;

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

  return {
    nearest(x, y) {
      let gap = Infinity;
      let found = -1;
      const scan = ({ from, to }: Box) => {
        for (let index = from; index < to; index++) {
          const segment = segments[index];
          const hit = nearestOnSegment(segment.a, segment.b, x, y);
          const value = hit.distance - (segment.halfA + hit.t * (segment.halfB - segment.halfA));
          if (value < gap || (value === gap && index < found)) {
            gap = value;
            found = index;
          }
        }
      };
      // The most promising box first, so that it bounds the others out.
      let first = -1;
      for (let i = 0; i < boxes.length; i++) {
        floors[i] = floor(boxes[i], x, y);
        if (first < 0 || floors[i] < floors[first]) first = i;
      }
      if (first >= 0) scan(boxes[first]);
      for (let i = 0; i < boxes.length; i++) {
        if (i !== first && floors[i] <= gap) scan(boxes[i]);
      }
      const segment = found < 0 ? null : segments[found];
      return { gap, a: segment ? segment.a : null, b: segment ? segment.b : null };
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

interface Contour {
  points: Point[];
  /** Ends at the window's edge instead of closing. */
  open: boolean;
}

/** Marching squares at height 0, stitched. Closed lines repeat their first point. */
function shores(window: TerrainWindow): Contour[] {
  const { cols, rows, ix0, iy0, step } = window;
  const height = window.channels.height;
  if (!height) throw new Error("Shores need the window's height.");

  /** A crossed lattice edge is keyed by its first node and its direction: 0 east, 1 south. */
  const points = new Map<number, Point>();
  const links = new Map<number, number[]>();
  const cross = (c: number, r: number, south: 0 | 1): number => {
    const key = (r * cols + c) * 2 + south;
    if (!points.has(key)) {
      const h0 = height[r * cols + c];
      const h1 = height[(r + south) * cols + c + 1 - south];
      const t = h0 / (h0 - h1);
      points.set(key, [(ix0 + c + (south ? 0 : t)) * step, (iy0 + r + (south ? t : 0)) * step]);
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

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const h = [height[r * cols + c], height[r * cols + c + 1], height[(r + 1) * cols + c + 1], height[(r + 1) * cols + c]];
      const wet = h.map((value) => value < 0);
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
  }

  const seen = new Set<number>();
  const walk = (start: number): number[] => {
    const keys = [start];
    seen.add(start);
    for (let at = start; ; ) {
      const next = links.get(at)?.find((key) => !seen.has(key));
      if (next === undefined) return keys;
      seen.add(next);
      keys.push(next);
      at = next;
    }
  };
  const order = [...links.keys()].sort((a, b) => a - b);
  const line = (keys: number[], open: boolean): Contour => ({
    points: keys.map((key) => points.get(key) as Point),
    open,
  });
  const out: Contour[] = [];
  // Open lines first, from their ends, so none is mistaken for a loop from its middle.
  for (const key of order) if (!seen.has(key) && links.get(key)?.length === 1) out.push(line(walk(key), true));
  for (const key of order) {
    if (seen.has(key)) continue;
    const keys = walk(key);
    out.push(line([...keys, keys[0]], false));
  }
  return out;
}

/** The stretches of a contour that are no river's bank. */
function awayFromCourses({ points, open }: Contour, index: CourseIndex): Contour[] {
  const bankPoint = points.map(([x, y]) => index.nearest(x, y).gap <= BANK_MARGIN);
  const first = bankPoint.indexOf(true);
  if (first < 0) return [{ points, open }];
  // A loop is turned to start on a bank, so no stretch is cut at an arbitrary seam.
  const order = open
    ? points.map((_, i) => i)
    : points.slice(1).map((_, i) => (first + i) % (points.length - 1));
  const out: Contour[] = [];
  let run: Point[] = [];
  for (const i of order) {
    if (!bankPoint[i]) run.push(points[i]);
    else if (run.length > 0) {
      out.push({ points: run, open });
      run = [];
    }
  }
  if (run.length > 0) out.push({ points: run, open });
  return out;
}

export function waterBodies(input: {
  courses: readonly Course[];
  window: TerrainWindow;
  proposedIds: ReadonlySet<string>;
  siteIds: ReadonlySet<string>;
  /** The DM's water strokes: a shore they reach is a painted lake. */
  painted: readonly Stroke[];
}): WaterBody[] {
  const { courses, window, proposedIds, siteIds, painted } = input;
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
    };
  });

  const index = indexCourses(courses);
  const coast = siteIds.has(SITE_COAST_ID);
  const still = shores(window)
    .flatMap((contour) => awayFromCourses(contour, index))
    .filter((contour) => contour.points.length >= 4)
    .map(({ points, open }): WaterBody => {
      const sea = coast && open;
      const kind = sea ? "sea" : "lake";
      // A shore point lies up to a node beyond the last wet one.
      const brushed = !sea && points.some(([x, y]) => paintedAt(painted, x, y, window.step));
      return {
        id: unique(idAt(`${kind}-`, points[0][0], points[0][1])),
        kind,
        source: sea ? "site" : brushed ? "brush" : "seed",
        course: null,
        banks: [points.map(tidyPoint)],
      };
    });

  return [...rivers, ...still];
}
