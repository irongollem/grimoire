/*
 * What the DM's brush does to a recipe's painted strokes, a town's scars among them (#1456). Pure: every function returns a new list and leaves its
 * input alone. Nothing here makes a stroke the parser (`public/placeRecipe.ts`) would drop: an edit over a limit
 * is refused with null instead.
 */
import { brushKind, type BrushPalette } from "@/mapwright/lib/brush/palettes";
import { arcLengths, nearestOnPolyline, simplifyLine } from "@/mapwright/lib/polyline";
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_RECIPE_STROKE_POINTS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
} from "@/mapwright/public/strokeLimits";
import type { Point, Stroke, PaintKind } from "@/mapwright/public/types";

/** To 10 cm, inside the coordinates the parser accepts, with no point repeated. */
function stored(points: readonly Point[], max: number): Point[] {
  const out: Point[] = [];
  const round = (v: number) => Math.max(-max, Math.min(max, Math.round(v * 10) / 10));
  for (const [x, y] of points) {
    const point: Point = [round(x), round(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  return out;
}

/** The path a drawn line becomes, or null when it is not enough for this kind. One point is a dab. */
export function fitPath<K extends PaintKind>(
  palette: BrushPalette<K>,
  raw: readonly Point[],
  kind: K,
  radius: number,
): Point[] | null {
  let tolerance = radius / 4;
  let path = simplifyLine(raw, tolerance);
  while (path.length > MAX_PATH_POINTS && tolerance > 0) {
    tolerance *= 2;
    path = simplifyLine(raw, tolerance);
  }
  path = stored(path, palette.maxCoord);
  if (path.length === 0) return null;
  const { shortest } = brushKind(palette, kind);
  if (shortest) {
    const lengths = arcLengths(path);
    if (lengths[lengths.length - 1] < shortest(radius)) return null;
  }
  return path;
}

const pointsIn = (stroke: Stroke<PaintKind>) => stroke.paths.reduce((sum, path) => sum + path.length, 0);

/** Whether `extra` more points still fit in the recipe's budget. */
function hasRoom(strokes: readonly Stroke<PaintKind>[], extra: number): boolean {
  return strokes.reduce((sum, stroke) => sum + pointsIn(stroke), extra) <= MAX_RECIPE_STROKE_POINTS;
}

export function addStroke<K extends PaintKind>(
  strokes: readonly Stroke<K>[],
  next: { id: string; kind: K; radius: number; path: Point[] },
): Stroke<K>[] | null {
  const { id, kind, radius, path } = next;
  if (strokes.length >= MAX_STROKES || path.length > MAX_PATH_POINTS || !hasRoom(strokes, path.length)) return null;
  return [...strokes, { id, kind, radius, paths: [path] }];
}

/** One more path on a stroke already there, in its own kind and radius. */
export function extendStroke<K extends PaintKind>(
  strokes: readonly Stroke<K>[],
  id: string,
  path: Point[],
): Stroke<K>[] | null {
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

export function removeStroke<K extends PaintKind>(strokes: readonly Stroke<K>[], id: string): Stroke<K>[] {
  return strokes.filter((stroke) => stroke.id !== id);
}

/**
 * The stroke under a point, the latest painted first, since it is the one on top. `slop` metres of grace. A kind
 * with a face (a cliff) is hit near its crest, not across the high ground its radius runs back over.
 */
export function strokeAt<K extends PaintKind>(
  palette: BrushPalette<K>,
  strokes: readonly Stroke<K>[],
  x: number,
  y: number,
  slop: number,
): Stroke<K> | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    const reach = slop + (brushKind(palette, stroke.kind).face ?? stroke.radius);
    if (stroke.paths.some((path) => nearestOnPolyline(path, x, y).distance <= reach)) return stroke;
  }
  return null;
}
