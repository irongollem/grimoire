/*
 * Flat geometry for the town generator (#1456): crossings, house footprints, rings and line thinning. Only
 * exact arithmetic and sqrt, so every machine decides the same overlaps. No input is mutated.
 */
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import type { Point } from "@/mapwright/public/types";

/** A turned rectangle: its centre, its facing as a unit vector, and half its size along and across it. */
export interface Box {
  x: number;
  y: number;
  cos: number;
  sin: number;
  halfW: number;
  halfD: number;
}

/** How far each box is pulled in before the overlap test, so terraced neighbours may share a wall. */
const TOUCH = 0.25;

/**
 * How far along p->q (0 to 1) it crosses a-b, or null. A crossing at p itself does not count, so a line that
 * starts on another is not stopped by it. Parallel and zero-length segments never cross.
 */
export function segmentHit(p: Point, q: Point, a: Point, b: Point): number | null {
  const rx = q[0] - p[0];
  const ry = q[1] - p[1];
  const sx = b[0] - a[0];
  const sy = b[1] - a[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den;
  const u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den;
  return t > 1e-6 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** The four corners in ring order, every side pushed out by `grow`. */
export function boxCorners(box: Box, grow = 0): Point[] {
  const { x, y, cos, sin } = box;
  const w = box.halfW + grow;
  const d = box.halfD + grow;
  return [
    [x - cos * w + sin * d, y - sin * w - cos * d],
    [x + cos * w + sin * d, y + sin * w - cos * d],
    [x + cos * w - sin * d, y + sin * w + cos * d],
    [x - cos * w - sin * d, y - sin * w + cos * d],
  ];
}

/** Separating axes: apart if the two footprints' shadows miss each other along any of their sides. */
export function boxesOverlap(a: Box, b: Box): boolean {
  // Most pairs asked are nowhere near each other: a metre clear of both circles needs no corners.
  const x = a.x - b.x;
  const y = a.y - b.y;
  const far = Math.sqrt(a.halfW * a.halfW + a.halfD * a.halfD) + Math.sqrt(b.halfW * b.halfW + b.halfD * b.halfD) + 1;
  if (x * x + y * y > far * far) return false;
  const first = boxCorners(a, -TOUCH);
  const second = boxCorners(b, -TOUCH);
  const axes: Point[] = [
    [a.cos, a.sin],
    [-a.sin, a.cos],
    [b.cos, b.sin],
    [-b.sin, b.cos],
  ];
  return axes.every(([ax, ay]) => {
    const one = first.map(([x, y]) => x * ax + y * ay);
    const two = second.map(([x, y]) => x * ax + y * ay);
    return Math.max(...one) >= Math.min(...two) && Math.max(...two) >= Math.min(...one);
  });
}

/** Whether the segment a-b comes into the box grown by `margin`; touching counts. */
export function boxHitsSegment(box: Box, a: Point, b: Point, margin: number): boolean {
  // Into the box's own frame, then clip the segment against its four sides (Liang-Barsky).
  const ax = (a[0] - box.x) * box.cos + (a[1] - box.y) * box.sin;
  const ay = (a[1] - box.y) * box.cos - (a[0] - box.x) * box.sin;
  const dx = (b[0] - box.x) * box.cos + (b[1] - box.y) * box.sin - ax;
  const dy = (b[1] - box.y) * box.cos - (b[0] - box.x) * box.sin - ay;
  const hx = box.halfW + margin;
  const hy = box.halfD + margin;
  const sides: [number, number][] = [
    [-dx, ax + hx],
    [dx, hx - ax],
    [-dy, ay + hy],
    [dy, hy - ay],
  ];
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of sides) {
    if (Math.abs(p) < 1e-9) {
      // Runs along this side: it is wholly inside of it or wholly outside.
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}

/** Even-odd rule; the ring closes itself from its last point to its first. */
export function pointInRing(ring: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    // Half-open in y, so a ray through a corner counts it once and a level edge not at all.
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Shoelace; positive when the ring turns from x toward y (clockwise on screen, y being south). */
export function ringArea(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    twice += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return twice / 2;
}

/** The centre of the ring's area, or of its corners when it encloses none. An empty ring has no centre. */
export function ringCentroid(ring: readonly Point[]): Point {
  if (ring.length === 0) throw new Error("ringCentroid: empty ring");
  // Measured from the first corner, so a ring far from the origin loses no precision.
  const [ox, oy] = ring[0];
  let twice = 0;
  let cx = 0;
  let cy = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0] - ox;
    const ay = ring[j][1] - oy;
    const bx = ring[i][0] - ox;
    const by = ring[i][1] - oy;
    const cross = ax * by - bx * ay;
    twice += cross;
    cx += (ax + bx) * cross;
    cy += (ay + by) * cross;
    sumX += bx;
    sumY += by;
  }
  // Rounding leaves a sliver of area on a straight line, which would throw the centre far off it.
  if (Math.abs(twice) < 1e-9) return [ox + sumX / ring.length, oy + sumY / ring.length];
  return [ox + cx / (3 * twice), oy + cy / (3 * twice)];
}

/** Douglas-Peucker: drop every point within `tolerance` of the line that is kept. Both ends stay. */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
  const kept = points.map((_, i) => i === 0 || i === points.length - 1);
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    let far = -1;
    let most = tolerance;
    for (let i = from + 1; i < to; i++) {
      const { distance } = nearestOnSegment(points[from], points[to], points[i][0], points[i][1]);
      // Strictly greater: the first of two equally far points wins.
      if (distance > most) {
        most = distance;
        far = i;
      }
    }
    if (far < 0) continue;
    kept[far] = true;
    spans.push([from, far], [far, to]);
  }
  return points.filter((_, i) => kept[i]).map(([x, y]): Point => [x, y]);
}
