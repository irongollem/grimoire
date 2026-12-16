/*
 * The DM's brush strokes, compiled once and then applied to one terrain sample at a time. A stroke is a soft
 * mask round a polyline; strokes run in the order they were drawn, so the last mark wins.
 *
 * Every height operation here is 1-Lipschitz in the height it receives (two samples never come out further
 * apart than they went in). The terrain relies on that to bound its level-of-detail error.
 */
import { arcLengths, chaikin, nearestOnSegment, polylineBounds, resample } from "@/mapwright/lib/polyline";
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

interface Segment {
  a: Point;
  b: Point;
  halfA: number;
  halfB: number;
  box: Rect;
}

interface Compiled {
  kind: StrokeKind;
  radius: number;
  box: Rect;
  segments: Segment[];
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
  const drawn = stroke.points.filter(
    (p, i) => i === 0 || p[0] !== stroke.points[i - 1][0] || p[1] !== stroke.points[i - 1][1],
  );
  if (drawn.length < 2) return null;
  const lengths = arcLengths(drawn);
  // At most 256 segments, however long the river is.
  const spacing = Math.max(stroke.radius / 2, lengths[lengths.length - 1] / 256);
  const points = resample(chaikin(resample(drawn, spacing), 3), spacing);
  const along = arcLengths(points);
  const total = along[along.length - 1];
  const halfWidth = along.map((length) => stroke.radius * (0.35 + 0.65 * Math.sqrt(length / total)));
  return { strokeId: stroke.id, points, halfWidth };
}

/**
 * Every box is padded by the reach of the widest part of the stroke, not of its own segment: then a segment
 * left out is farther than any that could matter, and the nearest of those left in is the true nearest.
 */
function compile(stroke: Stroke, points: readonly Point[], halfWidth: readonly number[]): Compiled {
  const pad = stroke.radius * (1 + FEATHER);
  const segments: Segment[] = [];
  const count = points.length === 1 ? 1 : points.length - 1;
  for (let i = 0; i < count; i++) {
    const end = points.length === 1 ? i : i + 1;
    const a: Point = [points[i][0], points[i][1]];
    const b: Point = [points[end][0], points[end][1]];
    segments.push({ a, b, halfA: halfWidth[i], halfB: halfWidth[end], box: polylineBounds([a, b], pad) });
  }
  return { kind: stroke.kind, radius: stroke.radius, box: polylineBounds(points, pad), segments };
}

function outside(box: Rect, x: number, y: number): boolean {
  return x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1;
}

export function compileStrokes(
  strokes: readonly Stroke[],
  depths: StrokeDepths,
): { courses: readonly Course[]; apply(point: TerrainPoint, x: number, y: number): void } {
  const courses: Course[] = [];
  const compiled: Compiled[] = [];
  for (const stroke of strokes) {
    if (stroke.points.length === 0 || !(stroke.radius > 0)) continue;
    if (stroke.kind === "river") {
      const course = courseOf(stroke);
      if (!course) continue;
      courses.push(course);
      compiled.push(compile(stroke, course.points, course.halfWidth));
    } else {
      compiled.push(
        compile(
          stroke,
          stroke.points,
          stroke.points.map(() => stroke.radius),
        ),
      );
    }
  }

  function apply(point: TerrainPoint, x: number, y: number): void {
    // Loops, not array methods: a 512x512 window runs this 262,144 times.
    for (const stroke of compiled) {
      if (outside(stroke.box, x, y)) continue;
      let distance = Infinity;
      let half = 0;
      for (const segment of stroke.segments) {
        if (outside(segment.box, x, y)) continue;
        const hit = nearestOnSegment(segment.a, segment.b, x, y);
        if (hit.distance < distance) {
          distance = hit.distance;
          half = lerp(segment.halfA, segment.halfB, hit.t);
        }
      }
      // In a gap between segment boxes the distance stays Infinity, and both masks below come out 0.
      const feather = FEATHER * half;
      const m = smoothstep((half + feather - distance) / (2 * feather));
      const spine = smoothstep(1 - distance / stroke.radius);
      EFFECTS[stroke.kind](point, m, spine, depths);
    }
  }

  return { courses, apply };
}
