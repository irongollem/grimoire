/*
 * Coastlines and soundings: marching squares over the grid's height (or the distance off shore), the segments chained
 * into lines in metres and smoothed. A line that closes (an island, a lake) repeats its first point at its end.
 * The edge a line crosses is worked out once from the edge's own two nodes, so the two cells that share an edge
 * agree on the point to the last bit and a ring closes exactly.
 */
import { chaikin } from "@/mapwright/lib/polyline";
import type { LandGrid } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Which edges of a cell, by the corners above the threshold: 1 top-left, 2 top-right, 4 bottom-right, 8 bottom-left. */
const PAIRS: readonly (string | null)[] = [
  null, "LT", "TR", "LR", "RB", "LTRB", "TB", "LB", "LB", "TB", "TRLB", "RB", "LR", "TR", "LT",
];

interface Segment {
  a: number;
  b: number;
}

/** The lines where `values` crosses `threshold` (above is inside), in metres. Open lines first, then rings. */
export function contourLines(grid: Pick<LandGrid, "cols" | "rows" | "step" | "ix0" | "iy0">, values: ArrayLike<number>, threshold: number): Point[][] {
  const { cols, rows, step, ix0, iy0 } = grid;
  const above = (c: number, r: number): boolean => values[r * cols + c] > threshold;

  /** An edge is keyed by its first node: horizontal (to the east) 2i, vertical (to the south) 2i + 1. */
  function pointOf(key: number): Point {
    const vertical = (key & 1) === 1;
    const i = (key - (key & 1)) / 2;
    const c = i % cols;
    const r = (i - c) / cols;
    const from = values[i];
    const to = vertical ? values[i + cols] : values[i + 1];
    const span = to - from;
    const t = Math.max(0, Math.min(1, (threshold - from) / (span === 0 ? 1e-9 : span)));
    const x = (ix0 + c) * step;
    const y = (iy0 + r) * step;
    return vertical ? [x, y + step * t] : [x + step * t, y];
  }

  const segments: Segment[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const code =
        (above(c, r) ? 1 : 0) | (above(c + 1, r) ? 2 : 0) | (above(c + 1, r + 1) ? 4 : 0) | (above(c, r + 1) ? 8 : 0);
      const pairs = PAIRS[code];
      if (code === 0 || code === 15 || pairs === null || pairs === undefined) continue;
      const i = r * cols + c;
      const edges: Record<string, number> = { T: 2 * i, L: 2 * i + 1, R: 2 * (i + 1) + 1, B: 2 * (i + cols) };
      for (let p = 0; p < pairs.length; p += 2) segments.push({ a: edges[pairs[p]], b: edges[pairs[p + 1]] });
    }
  }
  return chain(segments).map((keys) => keys.map(pointOf));
}

/** Segments into runs of edge keys: the runs that start at an open end, then the rings. */
function chain(segments: Segment[]): number[][] {
  const at = new Map<number, number[]>();
  segments.forEach((segment, i) => {
    for (const key of [segment.a, segment.b]) {
      const list = at.get(key);
      if (list) list.push(i);
      else at.set(key, [i]);
    }
  });
  const used = new Uint8Array(segments.length);
  const out: number[][] = [];

  function walk(first: number, flip: boolean): number[] {
    const start = segments[first];
    const line = flip ? [start.b, start.a] : [start.a, start.b];
    let key = line[1];
    used[first] = 1;
    for (;;) {
      const next = (at.get(key) ?? []).find((i) => used[i] === 0);
      if (next === undefined) return line;
      used[next] = 1;
      const segment = segments[next];
      key = segment.a === key ? segment.b : segment.a;
      line.push(key);
    }
  }

  segments.forEach((segment, i) => {
    if (used[i]) return;
    if ((at.get(segment.a) ?? []).length === 1) out.push(walk(i, false));
    else if ((at.get(segment.b) ?? []).length === 1) out.push(walk(i, true));
  });
  segments.forEach((_, i) => {
    if (!used[i]) out.push(walk(i, false));
  });
  return out;
}

/** True for a line that closes on itself. */
export function isRing(line: readonly Point[]): boolean {
  return line.length > 3 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];
}

/** Corner cutting that smooths a ring all the way round, its join included, and an open line with its ends pinned. */
export function smoothLine(line: readonly Point[], times: number): Point[] {
  if (!isRing(line)) return chaikin(line, times);
  let ring: Point[] = line.slice(0, -1).map(([x, y]): Point => [x, y]);
  for (let pass = 0; pass < times; pass++) {
    const next: Point[] = [];
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      next.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    ring = next;
  }
  return [...ring, [ring[0][0], ring[0][1]]];
}

/** Coastlines at height 0, once smoothed. */
export function coastOf(grid: LandGrid): Point[][] {
  return contourLines(grid, grid.height, 0).map((line) => smoothLine(line, 1));
}

/** The two soundings, in cells off shore as the canvas drew them, nested: a little off shore and a lot. */
export const SOUNDINGS = [1.7, 3.6] as const;
const SOUNDING_LEAST = 10;

export function shoalsOf(grid: LandGrid): Point[][][] {
  return SOUNDINGS.map((cells) =>
    contourLines(grid, grid.shore, cells)
      .filter((line) => line.length > SOUNDING_LEAST)
      .map((line) => smoothLine(line, 2)),
  );
}
