/*
 * What the DM's brush does to a recipe's strokes (#1456). Pure: every function returns a new list and leaves its
 * input alone. Nothing here makes a stroke the parser (`public/placeRecipe.ts`) would drop: an edit over a limit
 * is refused with null instead.
 */
import { CLIFF_FACE } from "@/mapwright/lib/strokes";
import { arcLengths, nearestOnPolyline, simplifyLine } from "@/mapwright/lib/polyline";
import { MAX_COORD } from "@/mapwright/public/lockShape";
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_RECIPE_STROKE_POINTS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
} from "@/mapwright/public/strokeLimits";
import type { Point, Stroke, TownStrokeKind } from "@/mapwright/public/types";

export interface BrushSize {
  /** Metres of radius, like the other three. */
  min: number;
  max: number;
  step: number;
  start: number;
}

export const BRUSH_SIZES: Record<TownStrokeKind, BrushSize> = {
  water: { min: 10, max: 300, step: 10, start: 30 },
  river: { min: 4, max: 40, step: 2, start: 12 },
  high: { min: 20, max: 300, step: 10, start: 60 },
  cliff: { min: 20, max: 200, step: 10, start: 40 },
  forest: { min: 10, max: 300, step: 10, start: 40 },
  clear: { min: 10, max: 300, step: 10, start: 30 },
};

/** A river or a cliff is a line: a tap does not make one, and its radius is not a width of ground. */
function isLineKind(kind: TownStrokeKind): boolean {
  return kind === "river" || kind === "cliff";
}

/** The shortest line worth keeping, in metres: a shorter one reads as a slip of the finger. */
function shortestLine(kind: TownStrokeKind, radius: number): number {
  // A cliff's radius is how far the high ground runs back, not a width, so it says nothing about length.
  return kind === "cliff" ? 40 : Math.max(40, 4 * radius);
}

/** To 10 cm, inside the coordinates the parser accepts, with no point repeated. */
function stored(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  const round = (v: number) => Math.max(-MAX_COORD, Math.min(MAX_COORD, Math.round(v * 10) / 10));
  for (const [x, y] of points) {
    const point: Point = [round(x), round(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  return out;
}

/** The path a drawn line becomes, or null when it is not enough for this kind. One point is a dab. */
export function fitPath(raw: readonly Point[], kind: TownStrokeKind, radius: number): Point[] | null {
  let tolerance = radius / 4;
  let path = simplifyLine(raw, tolerance);
  while (path.length > MAX_PATH_POINTS && tolerance > 0) {
    tolerance *= 2;
    path = simplifyLine(raw, tolerance);
  }
  path = stored(path);
  if (path.length === 0) return null;
  if (isLineKind(kind)) {
    const lengths = arcLengths(path);
    if (lengths[lengths.length - 1] < shortestLine(kind, radius)) return null;
  }
  return path;
}

const pointsIn = (stroke: Stroke) => stroke.paths.reduce((sum, path) => sum + path.length, 0);

/** Whether `extra` more points still fit in the recipe's budget. */
function hasRoom(strokes: readonly Stroke[], extra: number): boolean {
  return strokes.reduce((sum, stroke) => sum + pointsIn(stroke), extra) <= MAX_RECIPE_STROKE_POINTS;
}

export function addStroke(
  strokes: readonly Stroke<TownStrokeKind>[],
  next: { id: string; kind: TownStrokeKind; radius: number; path: Point[] },
): Stroke<TownStrokeKind>[] | null {
  const { id, kind, radius, path } = next;
  if (strokes.length >= MAX_STROKES || path.length > MAX_PATH_POINTS || !hasRoom(strokes, path.length)) return null;
  return [...strokes, { id, kind, radius, paths: [path] }];
}

/** One more path on a stroke already there, in its own kind and radius. */
export function extendStroke(
  strokes: readonly Stroke<TownStrokeKind>[],
  id: string,
  path: Point[],
): Stroke<TownStrokeKind>[] | null {
  const target = strokes.find((stroke) => stroke.id === id);
  if (
    !target ||
    target.paths.length >= MAX_PATHS ||
    path.length > MAX_PATH_POINTS ||
    pointsIn(target) + path.length > MAX_STROKE_POINTS ||
    !hasRoom(strokes, path.length)
  ) {
    return null;
  }
  return strokes.map((stroke) => (stroke === target ? { ...stroke, paths: [...stroke.paths, path] } : stroke));
}

export function removeStroke(strokes: readonly Stroke<TownStrokeKind>[], id: string): Stroke<TownStrokeKind>[] {
  return strokes.filter((stroke) => stroke.id !== id);
}

/**
 * The stroke under a point, the latest painted first, since it is the one on top. `slop` metres of grace. A cliff
 * is hit near its crest, not across the high ground its radius runs back over.
 */
export function strokeAt(
  strokes: readonly Stroke<TownStrokeKind>[],
  x: number,
  y: number,
  slop: number,
): Stroke<TownStrokeKind> | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    const reach = slop + (stroke.kind === "cliff" ? CLIFF_FACE : stroke.radius);
    if (stroke.paths.some((path) => nearestOnPolyline(path, x, y).distance <= reach)) return stroke;
  }
  return null;
}
