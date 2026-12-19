/*
 * Routing a road over the town's ground (#1456): round water and whatever else is blocked, preferring level
 * ways. The only town module that imports lib/path.ts.
 */
import { stepOf } from "@/mapwright/lib/lattice";
import { findPath } from "@/mapwright/lib/path";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { Point } from "@/mapwright/public/types";

/** A road keeps this far from the water's edge. */
export const DRY_GAP = 2;
/** Metres between the points tested along a line, so a narrow river is not stepped over. */
const SAMPLE = 4;
const GRADE_COST = 6;
/**
 * In hill country a step steeper than `EASY_GRADE` costs the square of what it is over, so a road climbs a slope
 * aslant and doubles back rather than going straight up it. A cost that only grew with the grade would make the
 * zigzag, which is longer, no cheaper than the straight climb.
 */
const EASY_GRADE = 0.1;
const CLIMB_COST = 150;
/**
 * Extra cost of a metre on a cliff's face, over the 1 a level metre costs. A road crosses a face only by a stair,
 * and a stair is worth some way round: a square crossing is about 24 m of face, as dear as 580 m of level road, so
 * a road goes round the end of a short cliff and over a long one. A slanting crossing has more face to it, which
 * is what squares it (16 left seed 1456's spoke crossing at 64 degrees once the keep stayed beyond the paint, #1456).
 */
const CLIFF_COST = 24;

/** Whether every point along the line, ends included, passes. */
export function lineClear(points: readonly Point[], ok: (x: number, y: number) => boolean): boolean {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const dx = points[i][0] - ax;
    const dy = points[i][1] - ay;
    const count = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / SAMPLE));
    for (let k = 0; k <= count; k++) {
      if (!ok(ax + (dx * k) / count, ay + (dy * k) / count)) return false;
    }
  }
  return true;
}

/** Metres of the line that lie on a cliff's face, to the sample step. */
export function metresOnFace(points: readonly Point[], ground: Ground): number {
  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const dx = points[i][0] - ax;
    const dy = points[i][1] - ay;
    const length = Math.sqrt(dx * dx + dy * dy);
    const count = Math.max(1, Math.ceil(length / SAMPLE));
    for (let k = 0; k < count; k++) {
      if (ground.cliff(ax + (dx * (k + 0.5)) / count, ay + (dy * (k + 0.5)) / count)) metres += length / count;
    }
  }
  return metres;
}

/** More nodes either way than the finest search of a sheet has. */
const REACH = 32768;
const KNOWN = new WeakMap<Ground, Map<number, Map<number, number>>>();

function gapsOf(ground: Ground, step: number): Map<number, number> {
  let steps = KNOWN.get(ground);
  if (!steps) KNOWN.set(ground, (steps = new Map()));
  let gaps = steps.get(step);
  if (!gaps) steps.set(step, (gaps = new Map()));
  return gaps;
}

export function routeOnGround(input: {
  ground: Ground;
  from: Point;
  to: Point | ((x: number, y: number) => boolean);
  lod: number;
  blocked?: (x: number, y: number) => boolean;
  extraCost?: (x: number, y: number) => number;
}): Point[] | null {
  const { ground, from, to, lod, blocked, extraCost } = input;
  const step = stepOf(lod);
  const open = (x: number, y: number) => ground.waterGap(x, y) >= DRY_GAP && !blocked?.(x, y);
  const free = (x: number, y: number) => !blocked?.(x, y);
  // Every road searches the same ground, so a node's distance to the water is asked once.
  const gaps = gapsOf(ground, step);
  const gapAt = (ix: number, iy: number, x: number, y: number) => {
    const key = (iy + REACH) * 2 * REACH + (ix + REACH);
    let gap = gaps.get(key);
    if (gap === undefined) gaps.set(key, (gap = ground.waterGap(x, y)));
    return gap;
  };
  const goal = typeof to === "function" ? (ix: number, iy: number) => to(ix * step, iy * step) : to;
  const result = findPath({
    from,
    to: goal,
    lod,
    within: ground.bounds,
    cost: (ax, ay, bx, by) => {
      const x0 = ax * step;
      const y0 = ay * step;
      const x1 = bx * step;
      const y1 = by * step;
      const length = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
      // The water's edge can be no nearer to the step than it is to its start, less the step: far enough from
      // it, only what is blocked needs walking.
      const dry = gapAt(ax, ay, x0, y0) - length >= DRY_GAP;
      if (!lineClear([[x0, y0], [x1, y1]], dry ? free : open)) return Infinity;
      const grade = Math.abs(ground.height(x1, y1) - ground.height(x0, y0)) / length;
      const face = metresOnFace([[x0, y0], [x1, y1]], ground);
      const over = ground.hilly ? Math.max(0, grade - EASY_GRADE) : 0;
      return 1 + GRADE_COST * grade + CLIMB_COST * over * over + (extraCost ? extraCost(x1, y1) : 0) + (face > 0 ? (CLIFF_COST * face) / length : 0);
    },
  });
  if (!result.found) return null;
  // The search runs on nodes; the line still starts and ends exactly where it was asked to.
  const points = result.points;
  const differs = (a: Point, b: Point) => a[0] !== b[0] || a[1] !== b[1];
  if (differs(points[0], from)) points.unshift([from[0], from[1]]);
  if (typeof to !== "function" && differs(points[points.length - 1], to)) points.push([to[0], to[1]]);
  return points;
}
