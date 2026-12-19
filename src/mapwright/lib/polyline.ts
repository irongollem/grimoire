/*
 * Polyline maths shared by the rivers and, later, the roads. Only + - * /, sqrt and the rounding functions:
 * those are exact by IEEE 754, so every machine draws the same line from the same stroke. No input is mutated.
 */
import type { Point, Rect } from "@/mapwright/public/types";

/** The length from the first point to each point. */
export function arcLengths(points: readonly Point[]): number[] {
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) {
      const dx = points[i][0] - points[i - 1][0];
      const dy = points[i][1] - points[i - 1][1];
      total += Math.sqrt(dx * dx + dy * dy);
    }
    lengths.push(total);
  }
  return lengths;
}

/** Points `spacing` apart or a little less, evenly by arc length, with both ends where they were. */
export function resample(points: readonly Point[], spacing: number): Point[] {
  if (points.length < 2) return points.map(([x, y]): Point => [x, y]);
  const lengths = arcLengths(points);
  const total = lengths[lengths.length - 1];
  // A spacing of 0 or less would ask for endlessly many segments.
  const count = spacing > 0 ? Math.max(1, Math.ceil(total / spacing)) : 1;
  const out: Point[] = [[points[0][0], points[0][1]]];
  let segment = 0;
  for (let i = 1; i < count; i++) {
    const at = (total * i) / count;
    while (segment < points.length - 2 && lengths[segment + 1] < at) segment++;
    const span = lengths[segment + 1] - lengths[segment];
    const t = span > 0 ? (at - lengths[segment]) / span : 0;
    const [ax, ay] = points[segment];
    const [bx, by] = points[segment + 1];
    out.push([ax + t * (bx - ax), ay + t * (by - ay)]);
  }
  const last = points[points.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

/**
 * Each segment cut into equal parts no longer than `spacing`, every drawn point kept. A segment's cuts depend
 * on its own two ends only, so adding to a line never moves what was already there.
 */
export function subdivide(points: readonly Point[], spacing: number): Point[] {
  const out = points.slice(0, 1).map(([x, y]): Point => [x, y]);
  for (let i = 1; i < points.length; i++) {
    const cut = resample([points[i - 1], points[i]], spacing);
    for (let k = 1; k < cut.length; k++) out.push(cut[k]);
  }
  return out;
}

/** Chaikin corner cutting, with both ends pinned so a line starts and stops where it was drawn. */
export function chaikin(points: readonly Point[], times: number): Point[] {
  let current = points.map(([x, y]): Point => [x, y]);
  for (let pass = 0; pass < times && current.length > 1; pass++) {
    const next: Point[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const [ax, ay] = current[i];
      const [bx, by] = current[i + 1];
      next.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

/** The nearest point of the segment a-b: its distance, and how far along from a (0..1) it lies. */
export function nearestOnSegment(a: Point, b: Point, x: number, y: number): { distance: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  // A segment of no length is its own start; dividing by it would give NaN.
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq)) : 0;
  const ex = x - (a[0] + t * dx);
  const ey = y - (a[1] + t * dy);
  return { distance: Math.sqrt(ex * ex + ey * ey), t };
}

/**
 * The nearest point of a polyline; the first segment wins a tie. One point is a segment of no length, and no
 * points at all are infinitely far away.
 */
export function nearestOnPolyline(
  points: readonly Point[],
  x: number,
  y: number,
): { distance: number; segment: number; t: number } {
  const best = { distance: Infinity, segment: 0, t: 0 };
  const segments = points.length === 1 ? 1 : points.length - 1;
  for (let i = 0; i < segments; i++) {
    const hit = nearestOnSegment(points[i], points[i + 1] ?? points[i], x, y);
    if (hit.distance < best.distance) {
      best.distance = hit.distance;
      best.segment = i;
      best.t = hit.t;
    }
  }
  return best;
}

/** The box round the points, grown by `pad` on every side. */
export function polylineBounds(points: readonly Point[], pad: number): Rect {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) {
    box.x0 = Math.min(box.x0, x - pad);
    box.y0 = Math.min(box.y0, y - pad);
    box.x1 = Math.max(box.x1, x + pad);
    box.y1 = Math.max(box.y1, y + pad);
  }
  return box;
}

/**
 * Douglas-Peucker: the fewest of the points that keep every dropped one within `tolerance` of the line. Both
 * ends stay. Iterative, so a long stroke cannot overflow the stack.
 */
export function simplifyLine(points: readonly Point[], tolerance: number): Point[] {
  if (points.length < 3) return points.map(([x, y]): Point => [x, y]);
  const keep = Array.from({ length: points.length }, () => false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const pending: [number, number][] = [[0, points.length - 1]];
  while (pending.length > 0) {
    const [from, to] = pending.pop() as [number, number];
    let far = -1;
    let farDistance = tolerance;
    for (let i = from + 1; i < to; i++) {
      const { distance } = nearestOnSegment(points[from], points[to], points[i][0], points[i][1]);
      if (distance > farDistance) {
        farDistance = distance;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = true;
      pending.push([from, far], [far, to]);
    }
  }
  return points.filter((_, i) => keep[i]).map(([x, y]): Point => [x, y]);
}
