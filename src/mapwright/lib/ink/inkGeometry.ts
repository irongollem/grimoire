/*
 * Shapes the ground ink is made of (#1456): washes wound one way so overlaps never cut a hole, ribbons round a
 * line, circles, smoothing, grid samples and the culling rectangle. Metres in, sheet units out where a Sheet is
 * given. Nothing here draws.
 */
import { vertexJitter } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, Shape, Sheet } from "@/mapwright/lib/ink/types";
import { clamp } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Grid } from "@/mapwright/public/town";
import type { Point, Rect, Seed } from "@/mapwright/public/types";

const SQRT_HALF = Math.SQRT1_2;
/** Where a round cap puts its points, as (across, along): 45, 90 and 135 degrees round from the side. */
const CAP: readonly (readonly [number, number])[] = [
  [SQRT_HALF, SQRT_HALF],
  [0, 1],
  [-SQRT_HALF, SQRT_HALF],
];
const MITRE_LIMIT = 0.55;
const CIRCLE = Array.from({ length: 12 }, (_, i) => direction((i * Math.PI) / 6));

/** The faster draw a page asks for while a slider moves. `DrawInput` carries it once the seam does. */
export function isDraft(input: DrawInput): boolean {
  return input.quality === "draft";
}

export function signedArea(path: ArrayLike<number>): number {
  const n = path.length / 2;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += path[2 * i] * path[2 * j + 1] - path[2 * j] * path[2 * i + 1];
  }
  return sum / 2;
}

export function reversed(path: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = path.length / 2 - 1; i >= 0; i--) out.push(path[2 * i], path[2 * i + 1]);
  return out;
}

/** Closed paths as one shape, every subpath wound the same way: under the nonzero rule they add, never cancel. */
export function washShape(paths: readonly ArrayLike<number>[]): Shape {
  return shapeOf(
    paths.map((path) => (signedArea(path) >= 0 ? path : reversed(path))),
    true,
  );
}

export function flat(points: readonly Point[]): number[] {
  const out: number[] = [];
  for (const [x, y] of points) out.push(x, y);
  return out;
}

/** A ring without its closing repeat. */
export function openRing(points: readonly Point[]): Point[] {
  const n = points.length;
  if (n > 1 && points[0][0] === points[n - 1][0] && points[0][1] === points[n - 1][1]) return points.slice(0, n - 1);
  return points.slice();
}

/** Even-odd over every ring, so a point on an island is outside. */
export function insideRings(rings: readonly (readonly Point[])[], [x, y]: Point): boolean {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
  }
  return hit;
}

/** Metres: the height of a band of the edge index. */
const BAND = 32;

/**
 * `insideRings` for many points against the same areas: each area's edges are listed by the bands of y they
 * reach, so a point asks only the few beside it. True when the point is inside any one area.
 */
export function insideAny(areas: readonly (readonly (readonly Point[])[])[]): (p: Point) => boolean {
  const indexed = areas.map((rings) => {
    const bands = new Map<number, number[]>();
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[j];
        for (let band = Math.floor(Math.min(ay, by) / BAND); band <= Math.floor(Math.max(ay, by) / BAND); band++) {
          const held = bands.get(band);
          if (held) held.push(ax, ay, bx, by);
          else bands.set(band, [ax, ay, bx, by]);
        }
      }
    }
    return bands;
  });
  return ([x, y]) =>
    indexed.some((bands) => {
      const edges = bands.get(Math.floor(y / BAND));
      if (!edges) return false;
      let hit = false;
      for (let i = 0; i < edges.length; i += 4) {
        const ay = edges[i + 1];
        const by = edges[i + 3];
        if (ay > y !== by > y && x < ((edges[i + 2] - edges[i]) * (y - ay)) / (by - ay) + edges[i]) hit = !hit;
      }
      return hit;
    });
}

/**
 * Rings wound by how deep they nest: an outline one way, an island or a clearing inside it the other, so the
 * nonzero rule leaves the inner one open and the filled side is always on the right of travel.
 */
export function nestedWinding(rings: readonly Point[][]): Point[][] {
  return rings.map((ring, i) => {
    const depth = rings.filter((other, j) => j !== i && insideRings([other], ring[0])).length;
    const wound = signedArea(flat(ring)) > 0;
    return wound === (depth % 2 === 0) ? ring : ring.slice().reverse();
  });
}

/** Corner cutting round a ring, every vertex moving. */
export function chaikinClosed(ring: readonly Point[], times: number): Point[] {
  let current = ring.map(([x, y]): Point => [x, y]);
  for (let pass = 0; pass < times && current.length > 2; pass++) {
    const next: Point[] = [];
    for (let i = 0; i < current.length; i++) {
      const [ax, ay] = current[i];
      const [bx, by] = current[(i + 1) % current.length];
      next.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by], [0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    current = next;
  }
  return current;
}

/** The points of a unit circle's twelve, scaled and moved. */
export function circle(x: number, y: number, r: number): number[] {
  const out: number[] = [];
  for (const [c, s] of CIRCLE) out.push(x + c * r, y + s * r);
  return out;
}

interface Frame {
  /** Left normal of each vertex, with the length that keeps the edge width at a bend. */
  nx: number[];
  ny: number[];
}

function frameOf(path: ArrayLike<number>): Frame | null {
  const n = path.length / 2;
  const sx: number[] = [];
  const sy: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = path[2 * i + 2] - path[2 * i];
    const dy = path[2 * i + 3] - path[2 * i + 1];
    const length = Math.sqrt(dx * dx + dy * dy);
    sx.push(length === 0 ? 0 : -dy / length);
    sy.push(length === 0 ? 0 : dx / length);
  }
  if (sx.every((v, i) => v === 0 && sy[i] === 0)) return null;
  const nx: number[] = [];
  const ny: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(sx.length - 1, i);
    let mx = sx[a] + sx[b];
    let my = sy[a] + sy[b];
    const length = Math.sqrt(mx * mx + my * my);
    if (length === 0) {
      mx = sx[b];
      my = sy[b];
    } else {
      mx /= length;
      my /= length;
    }
    // Stretched so the edge stays `half` from the line round a bend, but never into a spike.
    const along = Math.max(MITRE_LIMIT, mx * sx[b] + my * sy[b]);
    nx.push(mx / along);
    ny.push(my / along);
  }
  return { nx, ny };
}

/** `path` pushed sideways by `offset` (left of its direction when positive). */
export function offsetPath(path: ArrayLike<number>, offset: number): number[] {
  const frame = frameOf(path);
  const out: number[] = [];
  const n = path.length / 2;
  for (let i = 0; i < n; i++) {
    out.push(path[2 * i] + (frame ? frame.nx[i] * offset : 0), path[2 * i + 1] + (frame ? frame.ny[i] * offset : 0));
  }
  return out;
}

/** The outline of a line `half` either side of it, round ended when `caps`. Empty for a line of no length. */
export function ribbon(path: ArrayLike<number>, half: number, caps: boolean): number[] {
  const frame = frameOf(path);
  const n = path.length / 2;
  if (!frame || n < 2) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(path[2 * i] + frame.nx[i] * half, path[2 * i + 1] + frame.ny[i] * half);
  const cap = (x: number, y: number, nx: number, ny: number, dx: number, dy: number) => {
    for (const [across, along] of CAP) out.push(x + (dx * along + nx * across) * half, y + (dy * along + ny * across) * half);
  };
  const last = n - 1;
  const [dx, dy] = [path[2 * last] - path[2 * last - 2], path[2 * last + 1] - path[2 * last - 1]];
  const span = Math.sqrt(dx * dx + dy * dy) || 1;
  if (caps) cap(path[2 * last], path[2 * last + 1], -dy / span, dx / span, dx / span, dy / span);
  for (let i = last; i >= 0; i--) out.push(path[2 * i] - frame.nx[i] * half, path[2 * i + 1] - frame.ny[i] * half);
  if (caps) {
    const [sx, sy] = [path[2] - path[0], path[3] - path[1]];
    const first = Math.sqrt(sx * sx + sy * sy) || 1;
    cap(path[0], path[1], sy / first, -sx / first, -sx / first, -sy / first);
  }
  return out;
}

/** Bilinear value of a grid at metres, held at its edges. */
export function gridAt(grid: Grid, x: number, y: number): number {
  const gx = clamp((x - grid.x0) / grid.step, 0, grid.cols - 1);
  const gy = clamp((y - grid.y0) / grid.step, 0, grid.rows - 1);
  const c = Math.min(Math.floor(gx), grid.cols - 2);
  const r = Math.min(Math.floor(gy), grid.rows - 2);
  const fx = gx - c;
  const fy = gy - r;
  const at = r * grid.cols + c;
  const top = grid.values[at] * (1 - fx) + grid.values[at + 1] * fx;
  const bottom = grid.values[at + grid.cols] * (1 - fx) + grid.values[at + grid.cols + 1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/** What the sheet shows, in metres, grown by `margin`. */
export function viewRect(sheet: Sheet, margin: number): Rect {
  const halfWidth = sheet.view.width / 2 + margin;
  const halfHeight = sheet.height / (2 * sheet.k) + margin;
  return { x0: sheet.view.cx - halfWidth, y0: sheet.view.cy - halfHeight, x1: sheet.view.cx + halfWidth, y1: sheet.view.cy + halfHeight };
}

/** Whether the box round the points reaches the rectangle. */
export function touches(rect: Rect, points: readonly Point[]): boolean {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x0 <= rect.x1 && x1 >= rect.x0 && y0 <= rect.y1 && y1 >= rect.y0;
}

/** The point of a flat path at `distance` along it, with the direction there. Clamped to its ends. */
export function pointAlong(path: ArrayLike<number>, distance: number): { x: number; y: number; ux: number; uy: number } {
  let left = Math.max(0, distance);
  const n = path.length / 2;
  for (let i = 0; i + 1 < n; i++) {
    const dx = path[2 * i + 2] - path[2 * i];
    const dy = path[2 * i + 3] - path[2 * i + 1];
    const span = Math.sqrt(dx * dx + dy * dy);
    if (span > 0 && left <= span) {
      return { x: path[2 * i] + (dx * left) / span, y: path[2 * i + 1] + (dy * left) / span, ux: dx / span, uy: dy / span };
    }
    left -= span;
  }
  const [dx, dy] = [path[2 * n - 2] - path[2 * n - 4], path[2 * n - 1] - path[2 * n - 3]];
  const span = Math.sqrt(dx * dx + dy * dy) || 1;
  return { x: path[2 * n - 2], y: path[2 * n - 1], ux: dx / span, uy: dy / span };
}

export function pathLength(path: ArrayLike<number>): number {
  let total = 0;
  for (let i = 2; i + 1 < path.length; i += 2) {
    const dx = path[i] - path[i - 2];
    const dy = path[i + 1] - path[i - 1];
    total += Math.sqrt(dx * dx + dy * dy);
  }
  return total;
}

/** Corners nudged by the hand, in metres: the same spot is nudged the same way whatever the view. */
export function cornered(points: readonly Point[], metres: number, seed: Seed): Point[] {
  if (metres === 0) return points.slice();
  return points.map(([x, y]): Point => {
    const [jx, jy] = vertexJitter(seed, x, y);
    return [x + jx * metres, y + jy * metres];
  });
}
