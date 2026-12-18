/*
 * The DM's brush strokes, compiled once and then applied to one terrain sample at a time. A stroke is a soft
 * mask round its paths; strokes run in the order they were drawn, so the last mark wins.
 *
 * Every height operation here is 1-Lipschitz in the height it receives (two samples never come out further
 * apart than they went in). The terrain relies on that to bound its level-of-detail error.
 */
import { arcLengths, chaikin, nearestOnPolyline, nearestOnSegment, polylineBounds, subdivide } from "@/mapwright/lib/polyline";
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

/** A cliff's crest, the line the ground drops along, high ground on its left. Metres. */
export interface Cliff {
  strokeId: string;
  points: Point[];
}

/** Metres: the width of the face, the steep band on the low side of the crest. */
export const CLIFF_FACE = 16;
/** The high ground fades out over this many radii. */
export const CLIFF_TAIL = 3;
/**
 * Metres: how far the bare ground reaches past the face's foot and back from its lip. The town asks only a house's
 * centre whether it may stand, on an 8 m grid, so the margin below is what keeps the walls off the rock.
 */
const CLIFF_APRON = 12;
const CLIFF_LIP = 6;
/** Metres over which bare ground gives way to the ground beside it. */
const CLIFF_EDGE = 4;

/** Metres. */
export interface StrokeDepths {
  waterDepth: number;
  rise: number;
}

/** The soft edge, as a fraction of the radius and never of a sample step, so every lod draws the same edge. */
const FEATHER = 0.25;

/** How many neighbouring segments share one outer box, so a sample can pass over all of them at once. */
const BLOCK = 16;

/** What a segment of a crest knows beyond its ends. */
interface CliffPart {
  alongA: number;
  alongB: number;
  /** Unit normal to the left of travel, which is the high side. */
  normal: Point;
  /** The neighbours' normals, for the sign of a point nearest a vertex. */
  before: Point | null;
  after: Point | null;
}

interface Segment {
  a: Point;
  b: Point;
  halfA: number;
  halfB: number;
  box: Rect;
  cliff?: CliffPart;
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
  cliff?: { tail: number; total: number; end: number };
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

/** A cliff is not a mask round a line, so it has no effect here: see applyCliff. */
const EFFECTS: Record<Exclude<StrokeKind, "cliff">, Effect> = {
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

/** A path without repeated points. */
function distinct(path: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of path) {
    const last = out[out.length - 1];
    if (!last || point[0] !== last[0] || point[1] !== last[1]) out.push(point);
  }
  return out;
}

const gap = (a: Point, b: Point): number => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
};

/** The two lines as one, when an end of one is within `reach` of an end of the other; the closest pair of ends. */
function joined(a: Point[], b: Point[], reach: number): Point[] | null {
  const ends = [
    { gap: gap(a[a.length - 1], b[0]), of: () => [...a, ...b] },
    { gap: gap(a[0], b[b.length - 1]), of: () => [...b, ...a] },
    { gap: gap(a[a.length - 1], b[b.length - 1]), of: () => [...a, ...[...b].reverse()] },
    { gap: gap(a[0], b[0]), of: () => [...[...a].reverse(), ...b] },
  ];
  const best = ends.reduce((near, end) => (end.gap < near.gap ? end : near));
  return best.gap <= reach ? distinct(best.of()) : null;
}

/**
 * The channels of a river stroke: paths whose ends meet run on as one, and the rest stay apart, with no water
 * between them. With `height` (the ground before any river), each channel is turned to run downhill, except that
 * one ending on the side of another flows into it.
 */
function channelsOf(stroke: Stroke, height?: (x: number, y: number) => number): Point[][] {
  const reach = stroke.radius;
  let channels: Point[][] = [];
  for (const path of stroke.paths) {
    let line = distinct(path);
    if (line.length === 0) continue;
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < channels.length; i++) {
        const one = joined(channels[i], line, reach);
        if (!one) continue;
        line = one;
        channels = channels.filter((_, at) => at !== i);
        again = true;
        break;
      }
    }
    channels.push(line);
  }
  channels = channels.filter((channel) => channel.length >= 2);
  if (!height) return channels;
  return channels.map((channel) => {
    const first = channel[0];
    const last = channel[channel.length - 1];
    const onAnother = ([x, y]: Point) =>
      channels.some((other) => other !== channel && nearestOnPolyline(other, x, y).distance <= reach);
    const meets = [onAnother(first), onAnother(last)];
    const turn = meets[0] !== meets[1] ? meets[0] : height(first[0], first[1]) < height(last[0], last[1]);
    return turn ? [...channel].reverse() : channel;
  });
}

function courseOf(stroke: Stroke, drawn: readonly Point[]): Course {
  // Both steps are local, and the spacing is the brush's own: a river drawn further keeps its upper course.
  const points = chaikin(subdivide(drawn, stroke.radius / 2), 2);
  const along = arcLengths(points);
  const total = along[along.length - 1];
  const halfWidth = along.map((length) => stroke.radius * (0.35 + 0.65 * Math.sqrt(length / total)));
  return { strokeId: stroke.id, points, halfWidth };
}

/** One cliff path as a crest: no repeated points, cut to the face's width and rounded. Null for less than a line. */
function crestOf(path: readonly Point[]): Point[] | null {
  const kept: Point[] = [];
  for (const point of path) {
    const last = kept[kept.length - 1];
    if (!last || point[0] !== last[0] || point[1] !== last[1]) kept.push(point);
  }
  return kept.length < 2 ? null : chaikin(subdivide(kept, CLIFF_FACE), 2);
}

/** Every cliff of the strokes as drawn, for ink and for what needs only geometry. A later stroke's water is not applied. */
export function cliffEdges(strokes: readonly Stroke[]): Cliff[] {
  const out: Cliff[] = [];
  for (const stroke of strokes) {
    if (stroke.kind !== "cliff" || !(stroke.radius > 0)) continue;
    for (const path of stroke.paths) {
      const points = crestOf(path);
      if (points) out.push({ strokeId: stroke.id, points });
    }
  }
  return out;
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

/** A crest ready to apply: each segment knows its place along the line and which way is high. */
function compileCliff(stroke: Stroke, crest: readonly Point[]): Compiled {
  const tail = stroke.radius * CLIFF_TAIL;
  const pad = Math.max(tail, CLIFF_FACE + CLIFF_APRON);
  const along = arcLengths(crest);
  const total = along[along.length - 1];
  const normals = crest.slice(1).map(([x, y], i): Point => {
    const dx = x - crest[i][0];
    const dy = y - crest[i][1];
    const length = Math.sqrt(dx * dx + dy * dy);
    return length > 0 ? [dy / length, -dx / length] : [0, 0];
  });
  const segments = normals.map((normal, i): Segment => {
    const a: Point = [crest[i][0], crest[i][1]];
    const b: Point = [crest[i + 1][0], crest[i + 1][1]];
    const cliff = { alongA: along[i], alongB: along[i + 1], normal, before: normals[i - 1] ?? null, after: normals[i + 1] ?? null };
    return { a, b, halfA: 0, halfB: 0, box: polylineBounds([a, b], pad), cliff };
  });
  const blocks: Block[] = [];
  for (let i = 0; i < segments.length; i += BLOCK) {
    const group = segments.slice(i, i + BLOCK);
    blocks.push({ box: union(group.map((segment) => segment.box)), segments: group });
  }
  return {
    kind: "cliff",
    radius: stroke.radius,
    box: union(blocks.map((block) => block.box)),
    blocks,
    cliff: { tail, total, end: Math.min(4 * CLIFF_FACE, total / 2) },
  };
}

/** Drop, taper along the line, and the face, as in the design: a function of position and nothing else. */
function applyCliff(mark: Compiled, point: TerrainPoint, x: number, y: number, { rise }: StrokeDepths): void {
  const info = mark.cliff as NonNullable<Compiled["cliff"]>;
  let distance = Infinity;
  let best: Segment | null = null;
  let bestT = 0;
  for (const block of mark.blocks) {
    if (outside(block.box, x, y)) continue;
    for (const segment of block.segments) {
      if (outside(segment.box, x, y)) continue;
      const hit = nearestOnSegment(segment.a, segment.b, x, y);
      if (hit.distance < distance) {
        distance = hit.distance;
        best = segment;
        bestT = hit.t;
      }
    }
  }
  const part = best?.cliff;
  if (!best || !part) return;
  let [nx, ny] = part.normal;
  // At a bend both segments are equally near, so their normals decide together which side this is.
  const neighbour = bestT === 0 ? part.before : bestT === 1 ? part.after : null;
  if (neighbour) {
    nx += neighbour[0];
    ny += neighbour[1];
  }
  const from = bestT === 1 ? best.b : best.a;
  const s = (x - from[0]) * nx + (y - from[1]) * ny > 0 ? distance : -distance;
  const along = part.alongA + bestT * (part.alongB - part.alongA);
  const taper = smoothstep(Math.min(along, info.total - along) / info.end);
  let g = 0;
  if (s > 0) g = 1 - smoothstep(s / info.tail);
  else if (s > -CLIFF_FACE) g = smoothstep((s + CLIFF_FACE) / CLIFF_FACE);
  point.height += rise * taper * g;
  const foot = -(CLIFF_FACE + CLIFF_APRON);
  if (s < CLIFF_LIP && s > foot) {
    // The face is bare rock, and nothing is built or planted on it or so near that it would hang over it.
    const f = taper * smoothstep(Math.min(s - foot, CLIFF_LIP - s) / CLIFF_EDGE);
    point.clear = lerp(point.clear, 1, f);
    point.cover = lerp(point.cover, 0, f);
  }
}

function outside(box: Rect, x: number, y: number): boolean {
  return x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1;
}

export function compileStrokes(
  strokes: readonly Stroke[],
  depths: StrokeDepths,
  /** The ground before any river, which turns the DM's rivers downhill. Left out, a river runs as drawn. */
  height?: (x: number, y: number) => number,
): {
  /** The rivers, less whatever a later mark dried out. */
  courses: readonly Course[];
  /** The courses and the drawn lines of water and sea, for seeing a crossing narrower than a path's step. */
  waterLines: readonly (readonly Point[])[];
  /** The crests of the cliffs, less the stretches a later stroke drowns. */
  cliffs: readonly Cliff[];
  apply(point: TerrainPoint, x: number, y: number): void;
} {
  const compiled: Compiled[] = [];
  /** Water as drawn, with the index of the first stroke that came after it. */
  const drawn: { after: number; course?: Course; lines: Point[][] }[] = [];
  const crests: { after: number; strokeId: string; points: Point[] }[] = [];
  for (const stroke of strokes) {
    if (!(stroke.radius > 0)) continue;
    if (stroke.kind === "cliff") {
      for (const path of stroke.paths) {
        const points = crestOf(path);
        if (!points) continue;
        compiled.push(compileCliff(stroke, points));
        crests.push({ after: compiled.length, strokeId: stroke.id, points });
      }
      continue;
    }
    const channels = stroke.kind === "river" ? channelsOf(stroke, height).map((line) => courseOf(stroke, line)) : null;
    const lines: Line[] =
      channels ?? stroke.paths.map((points) => ({ points, halfWidth: points.map(() => stroke.radius) }));
    const mark = compile(stroke, lines);
    if (!mark) continue;
    compiled.push(mark);
    const after = compiled.length;
    if (channels) {
      for (const course of channels) drawn.push({ after, course, lines: [] });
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
      if (stroke.cliff) {
        applyCliff(stroke, point, x, y, depths);
        continue;
      }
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
      EFFECTS[stroke.kind as Exclude<StrokeKind, "cliff">](point, m, spine, depths);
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

  /** Whether the strokes from `first` on put water here. */
  function drownedFrom(first: number): (x: number, y: number) => boolean {
    return (x, y) => {
      const probe: TerrainPoint = { height: 1, cover: 0, clear: 0, arid: 0, frozen: 0 };
      applyFrom(first, probe, x, y);
      return probe.height < 0;
    };
  }

  const cliffs: Cliff[] = [];
  for (const { after, strokeId, points } of crests) {
    for (const piece of clipLines([points], drownedFrom(after))) cliffs.push({ strokeId, points: piece });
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

  return { courses, waterLines, cliffs, apply: (point, x, y) => applyFrom(0, point, x, y) };
}
