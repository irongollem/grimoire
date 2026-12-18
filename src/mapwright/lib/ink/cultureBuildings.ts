/*
 * The builders' cultures in plan (#1456): how a footprint is drawn when dwarves, elves or halflings built it. Only
 * ink: the model's footprints, walls and trees are never changed, and the human drawing is what a recipe without a
 * culture gets, op for op. A dwarven footprint is squared and ruled crisp with a flat slab roof, an elven one is a
 * leaf of two arcs meeting in points, a halfling's has rounded corners.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { quantise } from "@/mapwright/lib/town/params";
import type { Culture } from "@/mapwright/public/ink";
import type { Point, Seed } from "@/mapwright/public/types";

/**
 * WHERE ROUND 2'S GENERATOR READS `culture` LATER. Today the culture only changes how the same town is drawn. The
 * generator will read the recipe's culture in `lib/town/generate.ts` (the lot and street layout in `blocks`/`lots`):
 * dwarven straight halls cut into rock, elven curves between the trees, halfling burrows in the hillside. Nothing
 * in the model depends on it yet; keep that reading in one place, and out of this drawing.
 */
export const GENERATOR_CULTURE_HOOK = "lib/town/generate.ts";

const KEEP = stage("ink.culture.keep");

/** Long side in units from which a halfling roof is rounded: before it the corner is under a unit. */
const ROUND_FROM = 3.5;

/** A footprint narrower than this share of its length takes a lengthwise leaf; a squatter one a diagonal leaf. */
const LEAF_SQUAT = 0.62;
/** Share of the room inside the footprint that a diagonal leaf fills: the rest is margin for rounding. */
const LEAF_FILL = 0.96;

/** Share of the town's trees an elven hand draws as great crowns, and how much larger they are. */
const ELVEN_GREAT_SHARE = 0.45;
const ELVEN_GREAT = 1.38;

/** A footprint's own axes: its longest side's direction, its middle, and its half lengths along and across. */
export interface RingFrame {
  cx: number;
  cy: number;
  ux: number;
  uy: number;
  hl: number;
  hs: number;
}

export function ringFrame(ring: readonly Point[]): RingFrame {
  let best = -1;
  let ux = 1;
  let uy = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const len = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
    if (len > best) {
      best = len;
      const l = Math.sqrt(len) || 1;
      ux = (bx - ax) / l;
      uy = (by - ay) / l;
    }
  });
  return frameAlong(ring, ux, uy);
}

/** The frame of a ring along a given direction, which need not be a unit vector. */
export function frameAlong(ring: readonly Point[], dirX: number, dirY: number): RingFrame {
  const norm = Math.sqrt(dirX * dirX + dirY * dirY) || 1;
  const [ux, uy] = [dirX / norm, dirY / norm];
  let a0 = Infinity;
  let a1 = -Infinity;
  let s0 = Infinity;
  let s1 = -Infinity;
  for (const [x, y] of ring) {
    const along = x * ux + y * uy;
    const across = y * ux - x * uy;
    a0 = Math.min(a0, along);
    a1 = Math.max(a1, along);
    s0 = Math.min(s0, across);
    s1 = Math.max(s1, across);
  }
  const [ma, ms] = [(a0 + a1) / 2, (s0 + s1) / 2];
  return { cx: ma * ux - ms * uy, cy: ma * uy + ms * ux, ux, uy, hl: (a1 - a0) / 2, hs: (s1 - s0) / 2 };
}

/** The point at `e` of the half length along and `f` of the half width across. */
export function frameAt(g: RingFrame, along: number, across: number): Point {
  return [g.cx + g.ux * along - g.uy * across, g.cy + g.uy * along + g.ux * across];
}

const areaOf = (ring: readonly Point[]): number => {
  let sum = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    sum += ax * by - bx * ay;
  });
  return Math.abs(sum) / 2;
};

/** Every edge of a four-cornered ring runs along or across its longest side. */
function isRectangle(ring: readonly Point[], g: RingFrame): boolean {
  if (ring.length !== 4) return false;
  return ring.every(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % 4];
    const len = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) || 1;
    const turn = Math.abs(((bx - ax) * g.ux + (by - ay) * g.uy) / len);
    return turn < 0.01 || turn > 0.99;
  });
}

/** The footprint squared to its oriented bounding rectangle; one that is no near-rectangle is left as it is. */
export function squaredRing(ring: readonly Point[]): Point[] {
  const g = ringFrame(ring);
  if (isRectangle(ring, g)) return ring.slice();
  if (areaOf(ring) < 0.75 * 4 * g.hl * g.hs) return ring.slice();
  return [frameAt(g, -g.hl, -g.hs), frameAt(g, g.hl, -g.hs), frameAt(g, g.hl, g.hs), frameAt(g, -g.hl, g.hs)];
}

/** How much longer, wider and at most how square (across over along) a dwarven hall is drawn than the model's lot. */
const CHUNK_ALONG = 1.05;
const CHUNK_ACROSS = 1.3;
const CHUNK_SQUARE = 0.75;
/** A footprint shorter than this many units across is a speck and is not grown. */
export const CHUNK_FROM = 3.5;

/**
 * The squared footprint, broader: a dwarven hall is a block of stone, so a long thin footprint is drawn wider and
 * squarer than the model's. Only a plain rectangle is grown; an L is left as it is, and so is a speck (the caller's).
 */
export function chunkyRing(ring: readonly Point[]): Point[] {
  const squared = squaredRing(ring);
  if (squared.length !== 4 || ring.length !== 4) return squared;
  const g = ringFrame(squared);
  const hl = g.hl * CHUNK_ALONG;
  const hs = Math.max(g.hs, Math.min(g.hl * CHUNK_SQUARE, g.hs * CHUNK_ACROSS));
  return [frameAt(g, -hl, -hs), frameAt(g, hl, -hs), frameAt(g, hl, hs), frameAt(g, -hl, hs)];
}

/** How far a leaf of half length `hl` and half width `sag` stands out from its axis at `along`: a circular arc. */
function bulgeAt(hl: number, sag: number, along: number): number {
  const radius = (hl * hl + sag * sag) / (2 * sag || 1);
  return Math.sqrt(Math.max(0, radius * radius - along * along)) - (radius - sag);
}

/** A leaf and the ridge it is drawn along: the ridge's two ends are its tips. */
export interface Leaf {
  ring: Point[];
  ridge: [Point, Point];
}

/**
 * A leaf: two arcs meeting in points. A long footprint takes its leaf along its length; a squat one, whose arcs would
 * round into a ball, takes it along a diagonal, tips at two corners, inside the rectangle either way.
 */
export function leafOf(ring: readonly Point[], steps: number): Leaf {
  const g = ringFrame(ring);
  const long = g.hs < g.hl * LEAF_SQUAT;
  const diag = Math.sqrt(g.hl * g.hl + g.hs * g.hs) || 1;
  // Along a diagonal the leaf lies in the kite from corner to corner, whose widest corners are 2 hl hs / diag off the
  // diagonal and a little along it. A parabola of sag s keeps inside the kite's straight sides at its outermost step
  // when s (1 + e) (1 + a) is at most that width, with e the step's share of the half length and a the corners' offset.
  const half = long ? g.hl : diag;
  const lastStep = 1 - 2 / steps;
  const offset = Math.abs(g.hl * g.hl - g.hs * g.hs) / (diag * diag);
  const sag = long ? g.hs : (LEAF_FILL * ((2 * g.hl * g.hs) / diag)) / ((1 + lastStep) * (1 + offset));
  const frame = long ? g : { ...g, ux: (g.ux * g.hl + g.uy * g.hs) / diag, uy: (g.uy * g.hl - g.ux * g.hs) / diag };
  const top: Point[] = [];
  const bottom: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const e = (2 * i) / steps - 1;
    const across = i === 0 || i === steps ? 0 : long ? bulgeAt(half, sag, e * half) : sag * (1 - e * e);
    top.push(frameAt(frame, e * half, -across));
    bottom.push(frameAt(frame, e * half, across));
  }
  return { ring: [...top, ...bottom.slice(1, -1).reverse()], ridge: [top[0], top[steps]] };
}

/**
 * The veins of an elven roof: short strokes from the ridge out toward the leaf's tip on both sides, as pairs of
 * points, along the ridge's own direction.
 */
export function leafVeins(ring: readonly Point[], ux: number, uy: number): [Point, Point][] {
  const g = frameAlong(ring, ux, uy);
  const veins: [Point, Point][] = [];
  for (const e of [-0.6, -0.25, 0.1, 0.45]) {
    const from = e * g.hl;
    const to = from + 0.3 * g.hl;
    // Inside the leaf's arcs, which never fall below a parabola of the same width.
    const reach = g.hs * (1 - (to / g.hl) * (to / g.hl)) * 0.86;
    for (const side of [-1, 1]) veins.push([frameAt(g, from, 0), frameAt(g, to, side * reach)]);
  }
  return veins;
}

/** Quarter turns for a rounded corner, in sixteenths of a turn from the first axis. */
const QUARTER = [
  [1, 0],
  [0.9239, 0.3827],
  [0.7071, 0.7071],
  [0.3827, 0.9239],
  [0, 1],
] as const;

/** The footprint's bounding rectangle with its corners rounded to about half the short side. */
export function roundedRing(ring: readonly Point[], coarse: boolean): Point[] {
  const g = ringFrame(ring);
  const r = Math.min(g.hl, g.hs) * 0.6;
  const arc = coarse ? [QUARTER[0], QUARTER[2], QUARTER[4]] : QUARTER;
  const out: Point[] = [];
  // Corners go round from the long side's far end: each is its centre and the arc's quarter turn from there.
  const corners: [number, number, (c: number, s: number) => [number, number]][] = [
    [1, 1, (c, s) => [c, s]],
    [-1, 1, (c, s) => [-s, c]],
    [-1, -1, (c, s) => [-c, -s]],
    [1, -1, (c, s) => [s, -c]],
  ];
  for (const [sx, sy, turn] of corners) {
    for (const [c, s] of arc) {
      const [ox, oy] = turn(c, s);
      out.push(frameAt(g, sx * (g.hl - r) + ox * r, sy * (g.hs - r) + oy * r));
    }
  }
  return out;
}

/** The part as its builders draw it, its ring and the ridge along it; the human one is the model's own part. */
export function culturePart<T extends { ring: Point[]; ridge: [Point, Point] }>(culture: Culture, part: T, units: number): T {
  if (culture === "dwarven") return { ...part, ring: units >= CHUNK_FROM ? chunkyRing(part.ring) : squaredRing(part.ring) };
  if (culture === "elven" && units >= 2.5) return { ...part, ...leafOf(part.ring, units >= 9 ? 6 : units >= 5 ? 4 : 2) };
  if (culture === "halfling" && units >= ROUND_FROM) return { ...part, ring: roundedRing(part.ring, units < 7) };
  return part;
}

/** How much larger an elven hand draws the crown of the tree at (x, y); every other culture draws it as it stands. */
export function crownScale(culture: Culture, seed: Seed, x: number, y: number): number {
  if (culture !== "elven") return 1;
  return rand01(seed, KEEP, quantise(x), quantise(y), 0) < ELVEN_GREAT_SHARE ? ELVEN_GREAT : 1;
}

/** A dwarven slab: what the flat roof is made of, in metres, from the squared rectangle. */
export interface Slab {
  /** The parapet: the rim of the slab, drawn inside the outline. */
  parapet: Point[];
  /** The step of a large roof, a second rectangle within the first; empty on a small one. */
  step: Point[];
  /** Short courses across the rim, as pairs of points, outer then inner. */
  courses: [Point, Point][];
  /** The rim between the wall and the parapet, to be darkened, as one path: the wall round, then the parapet back the other way (nonzero winding leaves the middle empty). */
  rim: Point[];
  /** The stone's bond on the slab's face: rows and staggered joints, as pairs of points; empty on a small roof. */
  joints: [Point, Point][];
}

/** The slab of a dwarven roof: parapet, step and the coursing across the rim, from its size in units. */
export function slabOf(ring: readonly Point[], k: number, seed: Seed, draft: boolean): Slab {
  const g = ringFrame(ring);
  const long = 2 * g.hl * k;
  const inset = Math.min(Math.max(g.hs * 0.22, 0.8 / k), g.hs * 0.45);
  const rect = (d: number): Point[] => [frameAt(g, -g.hl + d, -g.hs + d), frameAt(g, g.hl - d, -g.hs + d), frameAt(g, g.hl - d, g.hs - d), frameAt(g, -g.hl + d, g.hs - d)];
  const parapet = rect(inset);
  const step = long >= 11 ? rect(inset * 2.1) : [];
  const courses: [Point, Point][] = [];
  if (!draft && long >= 8) {
    const count = Math.max(3, Math.floor(long / 2.4));
    const [qx, qy] = [quantise(g.cx), quantise(g.cy)];
    for (let i = 0; i < count; i++) {
      if (rand01(seed, KEEP, qx, qy, 100 + i) < 0.1) continue;
      const along = -g.hl + inset + ((2 * g.hl - 2 * inset) * (i + 0.5)) / count;
      for (const side of [-1, 1]) courses.push([frameAt(g, along, side * g.hs), frameAt(g, along, side * (g.hs - inset))]);
    }
  }
  const outer = rect(0);
  const rim = [...outer, outer[0], parapet[0], parapet[3], parapet[2], parapet[1], parapet[0]];
  const joints: [Point, Point][] = [];
  if (!draft && long >= 14) {
    const [hl, hs] = [g.hl - inset, g.hs - inset];
    const rows = Math.min(4, Math.max(2, Math.floor((2 * hs * k) / 5)));
    const cols = Math.min(6, Math.max(2, Math.floor((2 * hl * k) / 9)));
    const level = (j: number) => -hs + (2 * hs * j) / rows;
    for (let j = 1; j < rows; j++) joints.push([frameAt(g, -hl, level(j)), frameAt(g, hl, level(j))]);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const along = -hl + (2 * hl * (i + 0.5 + 0.5 * (j % 2))) / (cols + 0.5);
        joints.push([frameAt(g, along, level(j)), frameAt(g, along, level(j + 1))]);
      }
    }
  }
  return { parapet, step, courses, rim, joints };
}
