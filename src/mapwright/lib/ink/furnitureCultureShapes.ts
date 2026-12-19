/*
 * The small shapes the builders' cultures draw their furniture from (#1456): chamfered boxes, leaves, spirals,
 * and the sides of a frame. Plain geometry, no ink: every function returns points.
 */
import { direction } from "@/mapwright/lib/trig";
import type { Box } from "@/mapwright/lib/ink/types";
import type { Culture } from "@/mapwright/public/ink";

export const TAU = Math.PI * 2;

/** A box with its four corners cut by `c`, clockwise from the top left. */
export function chamfered({ x0, y0, x1, y1 }: Box, c: number): number[] {
  return [x0 + c, y0, x1 - c, y0, x1, y0 + c, x1, y1 - c, x1 - c, y1, x0 + c, y1, x0, y1 - c, x0, y0 + c];
}

/** `steps` + 1 points on a circle from `from` to `to` radians. */
export function arcPoints(cx: number, cy: number, r: number, from: number, to: number, steps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const [cos, sin] = direction(from + ((to - from) * i) / steps);
    out.push(cx + cos * r, cy + sin * r);
  }
  return out;
}

/** A closed circle as `steps` points. */
export function circlePoints(cx: number, cy: number, r: number, steps = 32): number[] {
  return arcPoints(cx, cy, r, 0, TAU * (1 - 1 / steps), steps - 1);
}

/** x,y pairs in reverse order. */
function reversed(points: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i], points[i + 1]);
  return out;
}

/** One side of a leaf from its base to its tip, as points; `side` is 1 or -1. */
export function leafSide(x: number, y: number, dx: number, dy: number, length: number, width: number, side: 1 | -1): number[] {
  const out: number[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const bulge = side * width * 4 * t * (1 - t);
    out.push(x + dx * length * t - dy * bulge, y + dy * length * t + dx * bulge);
  }
  return out;
}

/** A closed leaf from its base to a tip `length` away along the unit vector (dx, dy), `width` across at its widest. */
export function leaf(x: number, y: number, dx: number, dy: number, length: number, width: number): number[] {
  return [...leafSide(x, y, dx, dy, length, width, 1), ...reversed(leafSide(x, y, dx, dy, length, width, -1))];
}

/**
 * A leaf of a vine: narrow at its stalk, widest a third of the way out and drawn out to a fine point, `width` being
 * its half-width at the widest. One side of it when `side` is given, else the closed leaf.
 */
export function taperedLeaf(x: number, y: number, dx: number, dy: number, length: number, width: number): number[] {
  const side = (s: 1 | -1) => {
    const out: number[] = [];
    // t (1-t)^2 peaks at t = 1/3 with 4/27; scaled so that the peak is 1 (no powers: the drawing must not depend on the engine).
    const peak = 4 / 27;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const bulge = (s * width * t * (1 - t) * (1 - t)) / peak;
      out.push(x + dx * length * t - dy * bulge, y + dy * length * t + dx * bulge);
    }
    return out;
  };
  return [...side(1), ...reversed(side(-1))];
}

/** An outward spiral of `turns` turns from radius `from` to `to` about (cx, cy), starting at `start` radians. */
export function spiral(cx: number, cy: number, from: number, to: number, turns: number, start: number): number[] {
  const steps = Math.round(turns * 14);
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const [cos, sin] = direction(start + TAU * turns * f);
    const r = from + (to - from) * f;
    out.push(cx + cos * r, cy + sin * r);
  }
  return out;
}

/** One side of a rectangle: where it starts, which way it runs and which way is in, so a frame is drawn once and turned. */
export interface Side {
  ox: number;
  oy: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  length: number;
}

/** The four sides of `box`, clockwise from the top, each starting at its own corner. */
export function sidesOf(box: Box): Side[] {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  return [
    { ox: box.x0, oy: box.y0, ux: 1, uy: 0, nx: 0, ny: 1, length: w },
    { ox: box.x1, oy: box.y0, ux: 0, uy: 1, nx: -1, ny: 0, length: h },
    { ox: box.x1, oy: box.y1, ux: -1, uy: 0, nx: 0, ny: -1, length: w },
    { ox: box.x0, oy: box.y1, ux: 0, uy: -1, nx: 1, ny: 0, length: h },
  ];
}

/** The sheet point `u` along a side and `v` in from its edge. */
export function onSide(side: Side, u: number, v: number): [number, number] {
  return [side.ox + side.ux * u + side.nx * v, side.oy + side.uy * u + side.ny * v];
}

/** A step of `du` along and `dv` in, as a step of the sheet. */
export function alongSide(side: Side, du: number, dv: number): [number, number] {
  return [side.ux * du + side.nx * dv, side.uy * du + side.ny * dv];
}

/** The outline of a pin's name plate: cut square for the dwarves, pointed for the elves, rounded for the halflings. */
export function platePath(box: Box, culture: Culture): number[] {
  const { x0, y0, x1, y1 } = box;
  if (culture === "dwarven") return chamfered(box, 3);
  if (culture === "elven") {
    const mid = (y0 + y1) / 2;
    return [x0 + 4, y0, x1 - 4, y0, x1, mid, x1 - 4, y1, x0 + 4, y1, x0, mid];
  }
  if (culture === "halfling") {
    const r = Math.min(5, (y1 - y0) / 2);
    return [
      ...arcPoints(x1 - r, y0 + r, r, -TAU / 4, 0, 4),
      ...arcPoints(x1 - r, y1 - r, r, 0, TAU / 4, 4),
      ...arcPoints(x0 + r, y1 - r, r, TAU / 4, TAU / 2, 4),
      ...arcPoints(x0 + r, y0 + r, r, TAU / 2, (TAU * 3) / 4, 4),
    ];
  }
  return [x0, y0, x1, y0, x1, y1, x0, y1];
}
