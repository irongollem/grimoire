/*
 * The nearest paint to a place (#1456 M3b): every stroke of one kind in one tree of short pieces, so a sheet's
 * hundred thousand samples cost about the same for a dab as for the most a recipe may hold. A stroke's radius goes
 * with its pieces, and a search drops a branch that could not beat what it already has.
 */
import type { Point, Scar } from "@/mapwright/public/types";

/** Metres: the longest piece, unless the strokes are so long that they would make more than `MOST_PIECES`. */
const PIECE = 64;
const MOST_PIECES = 120_000;
const LEAF = 6;
/** Room in a sort key for a piece's own number: more than the most pieces there can be. */
const INDEXES = 1_048_576;
/** Numbers per piece: its two ends, then its stroke's radius. */
const WIDE = 5;
/** Numbers per node: its box, then the widest radius under it. */
const NODE = 5;

export interface ScarIndex {
  /**
   * The best `score` of any piece for a place: `score(radius, distance)` must not fall as the radius grows or the
   * distance shrinks. Starts at `floor`, stops looking once `enough` is reached, and leaves a branch that could
   * better what it has by no more than `slack`.
   */
  best(x: number, y: number, score: (radius: number, distance: number) => number, floor: number, enough: number, slack?: number): number;
}

/** Spreads the low 16 bits of `v` to every other bit: half of a Z-order key. */
function spaced(v: number): number {
  let n = v & 0xffff;
  n = (n | (n << 8)) & 0x00ff00ff;
  n = (n | (n << 4)) & 0x0f0f0f0f;
  n = (n | (n << 2)) & 0x33333333;
  return (n | (n << 1)) & 0x55555555;
}

function piecesOf(scars: readonly Scar[]): Float64Array {
  const segments: [Point, Point, number][] = [];
  let total = 0;
  for (const { paths, radius } of scars) {
    for (const path of paths) {
      for (let i = 0; i < path.length && i < Math.max(1, path.length - 1); i++) {
        const a = path[i];
        const b = path[i + 1] ?? a;
        segments.push([a, b, radius]);
        total += Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      }
    }
  }
  const longest = Math.max(PIECE, total / MOST_PIECES);
  const out: number[] = [];
  for (const [a, b, radius] of segments) {
    const parts = Math.max(1, Math.ceil(Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])) / longest));
    for (let n = 0; n < parts; n++) {
      out.push(
        a[0] + ((b[0] - a[0]) * n) / parts,
        a[1] + ((b[1] - a[1]) * n) / parts,
        a[0] + ((b[0] - a[0]) * (n + 1)) / parts,
        a[1] + ((b[1] - a[1]) * (n + 1)) / parts,
        radius,
      );
    }
  }
  return Float64Array.from(out);
}

export function scarIndex(scars: readonly Scar[]): ScarIndex {
  const loose = piecesOf(scars);
  const count = loose.length / WIDE;
  if (!count) return { best: (_x, _y, _score, floor) => floor };

  // In Z-order, neighbours in the list are neighbours on the ground, so runs of them make tight boxes.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < loose.length; i += WIDE) {
    x0 = Math.min(x0, loose[i]);
    y0 = Math.min(y0, loose[i + 1]);
    x1 = Math.max(x1, loose[i]);
    y1 = Math.max(y1, loose[i + 1]);
  }
  const scale = 65535 / Math.max(1, x1 - x0, y1 - y0);
  const keys = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const at = i * WIDE;
    const cx = Math.max(0, Math.min(65535, ((loose[at] + loose[at + 2]) / 2 - x0) * scale)) | 0;
    const cy = Math.max(0, Math.min(65535, ((loose[at + 1] + loose[at + 3]) / 2 - y0) * scale)) | 0;
    keys[i] = ((spaced(cx) | (spaced(cy) << 1)) >>> 0) * INDEXES + i;
  }
  keys.sort();
  const pieces = new Float64Array(loose.length);
  for (let i = 0; i < count; i++) {
    const from = (keys[i] % INDEXES) * WIDE;
    for (let k = 0; k < WIDE; k++) pieces[i * WIDE + k] = loose[from + k];
  }

  // A binary tree over the leaves, the children of node n at 2n+1 and 2n+2.
  let leaves = 1;
  while (leaves * LEAF < count) leaves *= 2;
  const nodes = new Float64Array((2 * leaves - 1) * NODE);
  for (let n = 2 * leaves - 2; n >= 0; n--) {
    let [a, b, c, d, r] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    if (n >= leaves - 1) {
      const first = (n - leaves + 1) * LEAF;
      for (let i = first; i < Math.min(count, first + LEAF); i++) {
        const at = i * WIDE;
        a = Math.min(a, pieces[at], pieces[at + 2]);
        b = Math.min(b, pieces[at + 1], pieces[at + 3]);
        c = Math.max(c, pieces[at], pieces[at + 2]);
        d = Math.max(d, pieces[at + 1], pieces[at + 3]);
        r = Math.max(r, pieces[at + 4]);
      }
    } else {
      for (const child of [(2 * n + 1) * NODE, (2 * n + 2) * NODE]) {
        a = Math.min(a, nodes[child]);
        b = Math.min(b, nodes[child + 1]);
        c = Math.max(c, nodes[child + 2]);
        d = Math.max(d, nodes[child + 3]);
        r = Math.max(r, nodes[child + 4]);
      }
    }
    nodes.set([a, b, c, d, r], n * NODE);
  }

  /** The most a node could score: nothing in it is nearer than its box or wider than its widest. */
  const boundOf = (n: number, x: number, y: number, score: (radius: number, distance: number) => number): number => {
    const at = n * NODE;
    if (nodes[at] === Infinity) return -Infinity;
    const dx = Math.max(nodes[at] - x, 0, x - nodes[at + 2]);
    const dy = Math.max(nodes[at + 1] - y, 0, y - nodes[at + 3]);
    return score(nodes[at + 4], Math.sqrt(dx * dx + dy * dy));
  };
  const open = new Int32Array(64);
  const bounds = new Float64Array(64);

  return {
    best(x, y, score, floor, enough, slack = 0) {
      let best = floor;
      let top = 0;
      open[0] = 0;
      bounds[0] = boundOf(0, x, y, score);
      top = 1;
      while (top > 0 && best < enough) {
        top--;
        if (bounds[top] <= (best > floor ? best + slack : best)) continue;
        const n = open[top];
        if (n >= leaves - 1) {
          const first = (n - leaves + 1) * LEAF;
          for (let i = first; i < Math.min(count, first + LEAF); i++) {
            const at = i * WIDE;
            const ax = pieces[at];
            const ay = pieces[at + 1];
            const ex = pieces[at + 2] - ax;
            const ey = pieces[at + 3] - ay;
            const span = ex * ex + ey * ey;
            const along = span > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / span)) : 0;
            const dx = x - ax - along * ex;
            const dy = y - ay - along * ey;
            const got = score(pieces[at + 4], Math.sqrt(dx * dx + dy * dy));
            if (got > best) best = got;
          }
          continue;
        }
        const left = 2 * n + 1;
        const a = boundOf(left, x, y, score);
        const b = boundOf(left + 1, x, y, score);
        // The likelier child goes on top, so it is looked into first.
        const near = a >= b ? left : left + 1;
        open[top] = near === left ? left + 1 : left;
        bounds[top] = Math.min(a, b);
        top++;
        open[top] = near;
        bounds[top] = Math.max(a, b);
        top++;
      }
      return best;
    },
  };
}
