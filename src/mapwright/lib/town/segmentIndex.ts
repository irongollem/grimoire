/*
 * A uniform grid over a set of barrier segments (#1456), so that "does the straight way from a to b meet any of
 * them" looks only at the segments in the cells the line passes through instead of at every one. A district over a
 * whole city asks it some hundreds of thousands of times of nine thousand barriers; the answer is the same as testing
 * every segment, only found without most of the tests.
 */
import { segmentHit } from "@/mapwright/lib/town/geom";
import type { Point } from "@/mapwright/public/types";

/** The side of a grid cell, in metres: a few blocks, so a house-sized barrier sits in one or two cells. */
const CELL = 60;
/** A segment is filed in cells this far beyond its box, so a crossing on a cell's edge is never missed to rounding. */
const MARGIN = 0.01;

export interface SegmentIndex {
  /** Whether the straight way from `a` to `b` meets any segment (exactly `segmentHit(a, b, p, q) !== null`, for some). */
  blocked: (a: Point, b: Point) => boolean;
  /** How many segment tests the questions asked so far have cost. */
  tests: () => number;
}

export function segmentIndex(edges: readonly (readonly [Point, Point])[]): SegmentIndex {
  const cells = new Map<number, number[]>();
  const slot = (cx: number, cy: number) => cx * 1_000_003 + cy;
  edges.forEach(([p, q], i) => {
    const x0 = Math.floor((Math.min(p[0], q[0]) - MARGIN) / CELL);
    const x1 = Math.floor((Math.max(p[0], q[0]) + MARGIN) / CELL);
    const y0 = Math.floor((Math.min(p[1], q[1]) - MARGIN) / CELL);
    const y1 = Math.floor((Math.max(p[1], q[1]) + MARGIN) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const held = cells.get(slot(cx, cy));
        if (held) held.push(i);
        else cells.set(slot(cx, cy), [i]);
      }
    }
  });
  const seen = new Int32Array(edges.length).fill(-1);
  let asked = 0;
  let spent = 0;

  const blocked = (a: Point, b: Point): boolean => {
    const id = asked++;
    const hitsIn = (cx: number, cy: number): boolean => {
      const held = cells.get(slot(cx, cy));
      if (!held) return false;
      for (const i of held) {
        if (seen[i] === id) continue;
        seen[i] = id;
        spent++;
        if (segmentHit(a, b, edges[i][0], edges[i][1]) !== null) return true;
      }
      return false;
    };
    // The cells the line runs through, walked one step at a time (Amanatides and Woo). A crossing lies in a cell the
    // line is in and the segment is filed in; the margin above files a segment in the cells beside its box too.
    let cx = Math.floor(a[0] / CELL);
    let cy = Math.floor(a[1] / CELL);
    const ex = Math.floor(b[0] / CELL);
    const ey = Math.floor(b[1] / CELL);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const stepX = dx === 0 ? Infinity : Math.abs(CELL / dx);
    const stepY = dy === 0 ? Infinity : Math.abs(CELL / dy);
    let tx = dx === 0 ? Infinity : ((dx > 0 ? (cx + 1) * CELL - a[0] : a[0] - cx * CELL) / Math.abs(dx));
    let ty = dy === 0 ? Infinity : ((dy > 0 ? (cy + 1) * CELL - a[1] : a[1] - cy * CELL) / Math.abs(dy));
    const limit = Math.abs(ex - cx) + Math.abs(ey - cy) + 2;
    for (let n = 0; n <= limit; n++) {
      if (hitsIn(cx, cy)) return true;
      if (cx === ex && cy === ey) break;
      if (tx < ty) {
        cx += sx;
        tx += stepX;
      } else {
        cy += sy;
        ty += stepY;
      }
    }
    return false;
  };
  return { blocked, tests: () => spent };
}
