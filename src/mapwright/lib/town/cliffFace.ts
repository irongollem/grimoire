/*
 * Where a brushed cliff's face is, for the stages that lay roads and plots (#1456). The crest arrives as
 * lib/strokes.ts has it, high ground on its left; the face is the band on the low side the ink draws as rock,
 * with a margin at the foot and at the lip so a step the town takes cannot hop over it.
 */
import { CLIFF_FACE, type Cliff } from "@/mapwright/lib/strokes";
import type { Point } from "@/mapwright/public/types";

/** Metres past the face's foot, and back from its lip, that a road still counts as on it. */
const FOOT_MARGIN = 4;
const LIP_MARGIN = 8;
const CELL = 24;
/** More cells either way than any sheet has, so two cells never share a number. */
const SPAN = 65536;
/** The reach of the band either side of the crest. */
const REACH = CLIFF_FACE + Math.max(FOOT_MARGIN, LIP_MARGIN);

interface Piece {
  a: Point;
  b: Point;
  /** Unit, pointing at the high ground. */
  normal: Point;
}

function normalOf(a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.sqrt(dx * dx + dy * dy);
  return length > 0 ? [dy / length, -dx / length] : [0, 0];
}

/** Whether a spot, metres, is on a cliff's face or its margins. False everywhere when there is no cliff. */
export function cliffFaceOf(cliffs: readonly Cliff[]): (x: number, y: number) => boolean {
  if (cliffs.length === 0) return () => false;
  const cells = new Map<number, Piece[]>();
  for (const { points } of cliffs) {
    const normals = points.slice(1).map((p, i) => normalOf(points[i], p));
    normals.forEach((normal, i) => {
      const [a, b] = [points[i], points[i + 1]];
      const piece: Piece = { a, b, normal };
      const x0 = Math.floor((Math.min(a[0], b[0]) - REACH) / CELL);
      const x1 = Math.floor((Math.max(a[0], b[0]) + REACH) / CELL);
      const y0 = Math.floor((Math.min(a[1], b[1]) - REACH) / CELL);
      const y1 = Math.floor((Math.max(a[1], b[1]) + REACH) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const key = cx * SPAN + cy;
          const held = cells.get(key);
          if (held) held.push(piece);
          else cells.set(key, [piece]);
        }
      }
    });
  }
  return (x, y) => {
    const best = REACH * REACH;
    let found: Piece | null = null;
    let bestSquare = Infinity;
    for (const piece of cells.get(Math.floor(x / CELL) * SPAN + Math.floor(y / CELL)) ?? []) {
      const dx = piece.b[0] - piece.a[0];
      const dy = piece.b[1] - piece.a[1];
      const along = dx * dx + dy * dy;
      const t = along > 0 ? Math.max(0, Math.min(1, ((x - piece.a[0]) * dx + (y - piece.a[1]) * dy) / along)) : 0;
      const ox = x - piece.a[0] - dx * t;
      const oy = y - piece.a[1] - dy * t;
      const square = ox * ox + oy * oy;
      if (square > best || square >= bestSquare) continue;
      bestSquare = square;
      found = piece;
    }
    if (!found) return false;
    // At a bend the nearest segment's side decides: a few metres of doubt at the corner, which the margins cover.
    const side = (x - found.a[0]) * found.normal[0] + (y - found.a[1]) * found.normal[1];
    const distance = Math.sqrt(bestSquare);
    // Positive is the high ground, where the lip is; negative the face down to its foot.
    return side > 0 ? distance < LIP_MARGIN : distance < CLIFF_FACE + FOOT_MARGIN;
  };
}
