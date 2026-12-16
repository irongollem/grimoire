/*
 * The DM's brush strokes, compiled once and then applied to one terrain sample at a time. A stroke is a soft
 * mask round its paths; strokes run in the order they were drawn, so the last mark wins.
 *
 * Every height operation here is 1-Lipschitz in the height it receives (two samples never come out further
 * apart than they went in). The terrain relies on that to bound its level-of-detail error.
 */
import { arcLengths, chaikin, nearestOnSegment, polylineBounds, subdivide } from "@/mapwright/lib/polyline";
import type { Point, Rect, Stroke, StrokeKind } from "@/mapwright/public/types";

export interface TerrainPoint {
  /** Metres above the water level: the sea on a land, the river or lake datum in a town. */
  height: number;
  /** 0..1, like the three below. */
  cover: number;
  clear: number;
  arid: number;
  frozen: number;
}

/** A river stroke smoothed and tapered, source to mouth. */
export interface Course {
  strokeId: string;
  points: Point[];
  halfWidth: number[];
}

/** Metres. */
export interface StrokeDepths {
  waterDepth: number;
  rise: number;
}

/** The soft edge, as a fraction of the radius and never of a sample step, so every lod draws the same edge. */
const FEATHER = 0.25;

/** How many neighbouring segments share one outer box, so a sample can pass over all of them at once. */
const BLOCK = 16;

interface Segment {
  a: Point;
  b: Point;
  halfA: number;
  halfB: number;
  box: Rect;
}

interface Block {
  box: Rect;
  segments: Segment[];
}

interface Compiled {
  kind: StrokeKind;
  radius: number;
  box: Rect;
  blocks: Block[];
}

/** One path ready to compile, with a half-width for each of its points. */
interface Line {
  points: readonly Point[];
  halfWidth: readonly number[];
}

/** `m` is the stroke's mask here; `spine` falls from 1 on the line itself to 0 one radius away. */
type Effect = (point: TerrainPoint, m: number, spine: number, depths: StrokeDepths) => void;

function lerp(a: number, b: number, m: number): number {
  return a + m * (b - a);
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

const flood: Effect = (point, m, _spine, { waterDepth }) => {
  point.height = lerp(point.height, Math.min(point.height, -waterDepth), m);
  point.cover = lerp(point.cover, 0, m);
};

const EFFECTS: Record<StrokeKind, Effect> = {
  water: flood,
  sea: flood,
  river: flood,
  land: (point, m, _spine, { waterDepth }) => {
    point.height = lerp(point.height, Math.max(point.height, 0.25 * waterDepth), m);
  },
  high: (point, m, _spine, { rise }) => {
    point.height += rise * m;
  },
  range: (point, m, spine, { rise }) => {
    // Lifted to dry land across the brush, but only the spine climbs: a ridge, not a plateau.
    point.height = lerp(point.height, Math.max(point.height, 0), m) + rise * spine;
  },
  forest: (point, m) => {
    point.cover = lerp(point.cover, 1, m);
    point.clear = lerp(point.clear, 0, m);
    point.arid = lerp(point.arid, 0, m);
    point.frozen = lerp(point.frozen, 0, m);
  },
  clear: (point, m) => {
    point.cover = lerp(point.cover, 0, m);
    point.clear = lerp(point.clear, 1, m);
  },
  desert: (point, m) => {
    point.cover = lerp(point.cover, 0, m);
    point.arid = lerp(point.arid, 1, m);
    point.frozen = lerp(point.frozen, 0, m);
  },
  ice: (point, m) => {
    point.cover = lerp(point.cover, 0, m);
    point.arid = lerp(point.arid, 0, m);
    point.frozen = lerp(point.frozen, 1, m);
  },
};

function courseOf(stroke: Stroke): Course | null {
  const drawn: Point[] = [];
  for (const path of stroke.paths) {
    for (const point of path) {
      const last = drawn[drawn.length - 1];
      if (!last || point[0] !== last[0] || point[1] !== last[1]) drawn.push(point);
    }
  }
  if (drawn.length < 2) return null;
  // Both steps are local, and the spacing is the brush's own: a river drawn further keeps its upper course.
  const points = chaikin(subdivide(drawn, stroke.radius / 2), 2);
  const along = arcLengths(points);
  const total = along[along.length - 1];
  const halfWidth = along.map((length) => stroke.radius * (0.35 + 0.65 * Math.sqrt(length / total)));
  return { strokeId: stroke.id, points, halfWidth };
}

/** The index ranges, end exclusive, of the stretches of a line that no dry point or dry midpoint breaks. */
function wetRuns(points: readonly Point[], dry: (x: number, y: number) => boolean): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  const close = (end: number): void => {
    if (start >= 0 && end - start >= 2) runs.push([start, end]);
    start = -1;
  };
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (dry(x, y)) {
      close(i);
      continue;
    }
    if (start >= 0 && dry((points[i - 1][0] + x) / 2, (points[i - 1][1] + y) / 2)) close(i);
    if (start < 0) start = i;
  }
  close(points.length);
  return runs;
}

/** What is left of the lines where `dry` is false. */
export function clipLines(lines: readonly (readonly Point[])[], dry: (x: number, y: number) => boolean): Point[][] {
  return lines.flatMap((line) => wetRuns(line, dry).map(([from, to]) => line.slice(from, to)));
}

/** As clipLines, each piece keeping its stroke and its own half-widths. */
export function clipCourses(courses: readonly Course[], dry: (x: number, y: number) => boolean): Course[] {
  return courses.flatMap(({ strokeId, points, halfWidth }) =>
    wetRuns(points, dry).map(([from, to]) => ({
      strokeId,
      points: points.slice(from, to),
      halfWidth: halfWidth.slice(from, to),
    })),
  );
}

function union(boxes: readonly Rect[]): Rect {
  const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const box of boxes) {
    out.x0 = Math.min(out.x0, box.x0);
    out.y0 = Math.min(out.y0, box.y0);
    out.x1 = Math.max(out.x1, box.x1);
    out.y1 = Math.max(out.y1, box.y1);
  }
  return out;
}

/**
 * Every box is padded by the reach of the widest part of the stroke, not of its own segment: then a segment
 * left out is farther than any that could matter, and the nearest of those left in is the true nearest.
 * Null for a stroke with no point in it.
 */
function compile(stroke: Stroke, lines: readonly Line[]): Compiled | null {
  const pad = stroke.radius * (1 + FEATHER);
  const segments: Segment[] = [];
  for (const { points, halfWidth } of lines) {
    const count = points.length === 1 ? 1 : points.length - 1;
    for (let i = 0; i < count; i++) {
      const end = points.length === 1 ? i : i + 1;
      const a: Point = [points[i][0], points[i][1]];
      const b: Point = [points[end][0], points[end][1]];
      segments.push({ a, b, halfA: halfWidth[i], halfB: halfWidth[end], box: polylineBounds([a, b], pad) });
    }
  }
  if (segments.length === 0) return null;
  const blocks: Block[] = [];
  for (let i = 0; i < segments.length; i += BLOCK) {
    const group = segments.slice(i, i + BLOCK);
    blocks.push({ box: union(group.map((segment) => segment.box)), segments: group });
  }
  return { kind: stroke.kind, radius: stroke.radius, box: union(blocks.map((block) => block.box)), blocks };
}

function outside(box: Rect, x: number, y: number): boolean {
  return x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1;
}

export function compileStrokes(
  strokes: readonly Stroke[],
  depths: StrokeDepths,
): {
  /** The rivers, less whatever a later mark dried out. */
  courses: readonly Course[];
  /** The courses and the drawn lines of water and sea, for seeing a crossing narrower than a path's step. */
  waterLines: readonly (readonly Point[])[];
  apply(point: TerrainPoint, x: number, y: number): void;
} {
  const compiled: Compiled[] = [];
  /** Water as drawn, with the index of the first stroke that came after it. */
  const drawn: { after: number; course?: Course; lines: Point[][] }[] = [];
  for (const stroke of strokes) {
    if (!(stroke.radius > 0)) continue;
    let course: Course | null = null;
    let lines: Line[];
    if (stroke.kind === "river") {
      course = courseOf(stroke);
      if (!course) continue;
      lines = [course];
    } else {
      lines = stroke.paths.map((points) => ({ points, halfWidth: points.map(() => stroke.radius) }));
    }
    const mark = compile(stroke, lines);
    if (!mark) continue;
    compiled.push(mark);
    const after = compiled.length;
    if (course) {
      drawn.push({ after, course, lines: [] });
    } else if (stroke.kind === "water" || stroke.kind === "sea") {
      // A dab is a line of one point, which the clipping drops.
      drawn.push({ after, lines: stroke.paths.map((path) => subdivide(path, stroke.radius)) });
    }
  }

  function applyFrom(first: number, point: TerrainPoint, x: number, y: number): void {
    // Loops, not array methods: a 512x512 window runs this 262,144 times.
    for (let i = first; i < compiled.length; i++) {
      const stroke = compiled[i];
      if (outside(stroke.box, x, y)) continue;
      let distance = Infinity;
      let half = 0;
      for (const block of stroke.blocks) {
        if (outside(block.box, x, y)) continue;
        for (const segment of block.segments) {
          if (outside(segment.box, x, y)) continue;
          const hit = nearestOnSegment(segment.a, segment.b, x, y);
          if (hit.distance < distance) {
            distance = hit.distance;
            half = lerp(segment.halfA, segment.halfB, hit.t);
          }
        }
      }
      // In a gap between segment boxes the distance stays Infinity, and both masks below come out 0.
      const feather = FEATHER * half;
      const m = smoothstep((half + feather - distance) / (2 * feather));
      const spine = smoothstep(1 - distance / stroke.radius);
      EFFECTS[stroke.kind](point, m, spine, depths);
    }
  }

  /** Whether the strokes from `first` on turn water here into land. */
  function driedFrom(first: number): (x: number, y: number) => boolean {
    return (x, y) => {
      const probe: TerrainPoint = { height: -depths.waterDepth, cover: 0, clear: 0, arid: 0, frozen: 0 };
      applyFrom(first, probe, x, y);
      return probe.height >= 0 && probe.height > -depths.waterDepth;
    };
  }

  const courses: Course[] = [];
  const waterLines: Point[][] = [];
  for (const { after, course, lines } of drawn) {
    const dry = driedFrom(after);
    if (course) {
      for (const piece of clipCourses([course], dry)) {
        courses.push(piece);
        waterLines.push(piece.points);
      }
    } else {
      waterLines.push(...clipLines(lines, dry));
    }
  }

  return { courses, waterLines, apply: (point, x, y) => applyFrom(0, point, x, y) };
}
