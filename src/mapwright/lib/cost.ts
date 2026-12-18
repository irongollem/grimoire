/*
 * What a step over the ground costs, as data, so that a road or a river can be asked for across the worker
 * boundary. A generator that needs more than this wraps the CostField.
 */
import { stepOf } from "@/mapwright/lib/lattice";
import type { CostField } from "@/mapwright/lib/path";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import type { Terrain } from "@/mapwright/lib/terrain";
import type { Point } from "@/mapwright/public/types";

/** A line that changes what the ground near it costs. */
export type CostOverlay =
  /** A step with both ends within `radius` of the line costs `factor` as much: 0.3 is a road already built. */
  | { kind: "along"; points: readonly Point[]; radius: number; factor: number }
  /** A step that crosses or touches the line costs `factor` as much; null blocks it, as a wall does. */
  | { kind: "across"; points: readonly Point[]; factor: number | null };

export interface CostSpec {
  /** Added multiplier per metre of height gained or lost per metre walked. */
  slope: number;
  /** Extra per metre climbed per metre walked; rivers set it high. */
  uphill?: number;
  /** Added multiplier for a step into or over water; null blocks it. */
  water: number | null;
  /** Added multipliers for a step that ends in closed forest, desert, ice or ground brushed "nothing here". */
  cover: number;
  arid?: number;
  frozen?: number;
  clear?: number;
  /** Added multiplier for a step that meets a brushed cliff; null blocks it. Left out, a cliff costs nothing. */
  cliff?: number | null;
  overlays?: readonly CostOverlay[];
}

/** sqrt(2): the length of a diagonal step. */
const DIAGONAL = 1.4142135623730951;
/** Offsets a lattice index to be positive, and the width of a row of them: findPath stays within 2^25. */
const REACH = 33554432;
const SPAN = 67108864;
/** Side of a cell of the segment index, in steps. */
const CELL_STEPS = 32;

interface Line {
  a: Point;
  b: Point;
}

/** Which side of the line a-b the point is on: the sign of the cross product. */
function side(a: Point, b: Point, p: Point): number {
  return Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
}

/** Whether two segments cross or touch. */
function meet(p: Point, q: Point, { a, b }: Line): boolean {
  if (Math.max(p[0], q[0]) < Math.min(a[0], b[0]) || Math.min(p[0], q[0]) > Math.max(a[0], b[0])) return false;
  if (Math.max(p[1], q[1]) < Math.min(a[1], b[1]) || Math.min(p[1], q[1]) > Math.max(a[1], b[1])) return false;
  return side(p, q, a) * side(p, q, b) <= 0 && side(a, b, p) * side(a, b, q) <= 0;
}

/** The segments of some lines, filed by the cells their boxes (grown by `pad`) cover. */
function segmentIndex(lines: readonly (readonly Point[])[], cell: number, pad: number) {
  const cells = new Map<number, Line[]>();
  const column = (metres: number) => Math.floor(metres / cell);
  const key = (cx: number, cy: number) => (cy + REACH) * SPAN + (cx + REACH);
  for (const points of lines) {
    for (let i = 1; i < points.length; i++) {
      const line = { a: points[i - 1], b: points[i] };
      const { a, b } = line;
      for (let cy = column(Math.min(a[1], b[1]) - pad); cy <= column(Math.max(a[1], b[1]) + pad); cy++) {
        for (let cx = column(Math.min(a[0], b[0]) - pad); cx <= column(Math.max(a[0], b[0]) + pad); cx++) {
          const held = cells.get(key(cx, cy));
          if (held) held.push(line);
          else cells.set(key(cx, cy), [line]);
        }
      }
    }
  }
  /** Whether any segment filed near the step p-q passes `test`. */
  return (p: Point, q: Point, test: (line: Line) => boolean): boolean => {
    if (cells.size === 0) return false;
    for (let cy = column(Math.min(p[1], q[1])); cy <= column(Math.max(p[1], q[1])); cy++) {
      for (let cx = column(Math.min(p[0], q[0])); cx <= column(Math.max(p[0], q[0])); cx++) {
        if (cells.get(key(cx, cy))?.some(test)) return true;
      }
    }
    return false;
  };
}

export function terrainCost(terrain: Terrain, spec: CostSpec, lod: number): CostField {
  const step = stepOf(lod);
  const cell = step * CELL_STEPS;
  const nodes = new Map<number, { height: number; cover: number; arid: number; frozen: number; clear: number }>();
  const midpoints = new Map<number, boolean>();
  const wantPoint = spec.cover !== 0 || !!spec.arid || !!spec.frozen || !!spec.clear;

  const water = segmentIndex(terrain.waterLines, cell, 0);
  const cliffs = spec.cliff === undefined ? null : segmentIndex(terrain.cliffs.map((cliff) => cliff.points), cell, 0);
  const overlays = (spec.overlays ?? []).map((overlay) => ({
    overlay,
    near: segmentIndex([overlay.points], cell, overlay.kind === "along" ? overlay.radius : 0),
  }));
  // findPath counts a multiplier below 1 as 1. So the cheapest road is made the 1, and all else dearer by as much.
  let cheapest = 1;
  for (const { overlay } of overlays) {
    if (overlay.kind !== "along") continue;
    if (!(overlay.factor > 0)) throw new Error("A road's cost factor must be above 0.");
    cheapest = Math.min(cheapest, overlay.factor);
  }

  function node(ix: number, iy: number) {
    const key = (iy + REACH) * SPAN + (ix + REACH);
    let known = nodes.get(key);
    if (!known) {
      const x = ix * step;
      const y = iy * step;
      known = wantPoint
        ? terrain.at(x, y, lod)
        : { height: terrain.height(x, y, lod), cover: 0, arid: 0, frozen: 0, clear: 0 };
      nodes.set(key, known);
    }
    return known;
  }

  /** Whether the ground halfway along a step is under water: water too narrow for either end to stand in. */
  function wetBetween(ax: number, ay: number, bx: number, by: number): boolean {
    // Keyed on the half lattice, so a step and its reverse share a sample.
    const key = (ay + by + SPAN) * (4 * REACH) + (ax + bx + SPAN);
    let wet = midpoints.get(key);
    if (wet === undefined) {
      wet = terrain.height(((ax + bx) * step) / 2, ((ay + by) * step) / 2, lod) < 0;
      midpoints.set(key, wet);
    }
    return wet;
  }

  return (ax, ay, bx, by) => {
    const from = node(ax, ay);
    const to = node(bx, by);
    const p: Point = [ax * step, ay * step];
    const q: Point = [bx * step, by * step];
    // Between two dry ends a river can still be crossed: by its line, or under the middle of the step.
    const wet =
      to.height < 0 || (from.height >= 0 && (water(p, q, (line) => meet(p, q, line)) || wetBetween(ax, ay, bx, by)));
    if (wet && spec.water === null) return Infinity;

    const run = ax !== bx && ay !== by ? step * DIAGONAL : step;
    const grade = (to.height - from.height) / run;
    let multiplier = 1 + spec.slope * Math.abs(grade) + spec.cover * to.cover;
    multiplier += (spec.arid ?? 0) * to.arid + (spec.frozen ?? 0) * to.frozen + (spec.clear ?? 0) * to.clear;
    if (grade > 0) multiplier += (spec.uphill ?? 0) * grade;
    if (wet) multiplier += spec.water ?? 0;
    if (cliffs?.(p, q, (line) => meet(p, q, line))) {
      if (spec.cliff === null) return Infinity;
      multiplier += spec.cliff ?? 0;
    }

    // Two roads side by side are one road: the best factor, not both.
    let road = 1;
    for (const { overlay, near } of overlays) {
      if (overlay.kind === "along") {
        const within = ({ a, b }: Line) =>
          nearestOnSegment(a, b, p[0], p[1]).distance <= overlay.radius &&
          nearestOnSegment(a, b, q[0], q[1]).distance <= overlay.radius;
        if (overlay.factor < road && near(p, q, within)) road = overlay.factor;
      } else if (near(p, q, (line) => meet(p, q, line))) {
        if (overlay.factor === null) return Infinity;
        multiplier *= overlay.factor;
      }
    }
    return (multiplier * road) / cheapest;
  };
}
