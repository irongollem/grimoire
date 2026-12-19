/*
 * The open ground of a region's farms (#1456, design 12 frame 08): the fields as they are drawn (grown about their
 * owner until they read on this view), and the ground the woods keep clear of for them. The cleared ground is one
 * continuous shape per owner, not a disc per thing: every field's box with a margin, a halo round the owner, and a
 * stretch from the owner to each field and from each field to its nearest sister, so a farm's fields and the lanes
 * between them read as one stretch of open farmland and the wood begins beyond it.
 */
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import type { LandField } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** A patch is drawn no smaller than this share of the sheet's width across (its corners from its middle), as frame 08 draws them. */
export const FIELD_LEAST = 0.018;
export const FIELD_MOST = 40;
/** Metres of open ground kept round a hamlet's own place. */
export const HAMLET_HALO = 1800;
/** A field's open margin: at least this many metres, and this share of the view's width. */
const MARGIN_LEAST = 150;
const MARGIN_SHARE = 0.005;
/** Metres: the side of a cell of the index. */
const INDEX_CELL = 3000;

/** The ring grown about its owner so that its patch is not a speck on this view (the ring itself is not changed). */
export function readable(ring: readonly Point[], owner: Point | null, viewWidth: number): Point[] {
  let mx = 0;
  let my = 0;
  for (const [x, y] of ring) {
    mx += x / ring.length;
    my += y / ring.length;
  }
  let reach = 0;
  for (const [x, y] of ring) reach += Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)) / ring.length;
  const grow = Math.min(FIELD_MOST, Math.max(1, (FIELD_LEAST * viewWidth) / reach));
  if (grow === 1) return [...ring];
  const [ox, oy] = owner ?? [mx, my];
  return ring.map(([x, y]): Point => [ox + (x - ox) * grow, oy + (y - oy) * grow]);
}

/** Where every settlement and hamlet of the land stands, by id. */
export function ownersOf(draw: LandDraw): Map<string, Point> {
  const owners = new Map<string, Point>();
  for (const s of [...draw.model.settlements, ...(draw.detail?.hamlets ?? [])]) owners.set(s.id, [s.x, s.y]);
  return owners;
}

type Piece =
  | { k: "box"; x0: number; y0: number; x1: number; y1: number }
  | { k: "lane"; ax: number; ay: number; bx: number; by: number; r: number };

function inPiece(p: Piece, x: number, y: number): boolean {
  if (p.k === "box") return x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1;
  const dx = p.bx - p.ax;
  const dy = p.by - p.ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - p.ax) * dx + (y - p.ay) * dy) / len));
  const ex = p.ax + t * dx - x;
  const ey = p.ay + t * dy - y;
  return ex * ex + ey * ey <= p.r * p.r;
}

/**
 * Whether a point lies in ground a region's own people have cleared: round a hamlet, on or beside a field, or on the
 * way between a hamlet and its fields. Hamlets and fields exist only at a region window, and only the ones the year has
 * reached.
 */
export function clearedByRegion(draw: LandDraw): (x: number, y: number) => boolean {
  const { detail, growth, view } = draw;
  const hamlets = (detail?.hamlets ?? []).filter((h) => h.born <= growth);
  const fields = (detail?.fields ?? []).filter((f: LandField) => f.born <= growth && f.ring.length > 0);
  if (hamlets.length === 0 && fields.length === 0) return () => false;
  const owners = ownersOf(draw);
  const margin = Math.max(MARGIN_LEAST, MARGIN_SHARE * view.width);
  const pieces: Piece[] = [];
  const middles = new Map<string, Point[]>();
  for (const h of hamlets) pieces.push({ k: "lane", ax: h.x, ay: h.y, bx: h.x, by: h.y, r: HAMLET_HALO });
  for (const f of fields) {
    const owner = owners.get(f.of) ?? null;
    const ring = readable(f.ring, owner, view.width);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of ring) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    pieces.push({ k: "box", x0: x0 - margin, y0: y0 - margin, x1: x1 + margin, y1: y1 + margin });
    const mid: Point = [(x0 + x1) / 2, (y0 + y1) / 2];
    if (owner) pieces.push({ k: "lane", ax: owner[0], ay: owner[1], bx: mid[0], by: mid[1], r: 2 * margin });
    const list = middles.get(f.of) ?? [];
    list.push(mid);
    middles.set(f.of, list);
  }
  // Each field to its nearest sister of the same owner, so a gap between two fields is open ground too.
  for (const list of middles.values()) {
    for (let i = 0; i < list.length; i++) {
      let best = -1;
      let bestD = Infinity;
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        const d = (list[i][0] - list[j][0]) * (list[i][0] - list[j][0]) + (list[i][1] - list[j][1]) * (list[i][1] - list[j][1]);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      if (best >= 0) pieces.push({ k: "lane", ax: list[i][0], ay: list[i][1], bx: list[best][0], by: list[best][1], r: 2 * margin });
    }
  }
  // A grid of cells, each holding the pieces that reach it.
  const index = new Map<number, Piece[]>();
  const cellOf = (v: number): number => Math.floor(v / INDEX_CELL);
  const keyOf = (cx: number, cy: number): number => cx * 65536 + cy;
  for (const p of pieces) {
    const [a, b, c, d] = p.k === "box" ? [p.x0, p.y0, p.x1, p.y1] : [Math.min(p.ax, p.bx) - p.r, Math.min(p.ay, p.by) - p.r, Math.max(p.ax, p.bx) + p.r, Math.max(p.ay, p.by) + p.r];
    for (let cx = cellOf(a); cx <= cellOf(c); cx++) {
      for (let cy = cellOf(b); cy <= cellOf(d); cy++) {
        const held = index.get(keyOf(cx, cy));
        if (held) held.push(p);
        else index.set(keyOf(cx, cy), [p]);
      }
    }
  }
  return (x, y) => {
    const held = index.get(keyOf(cellOf(x), cellOf(y)));
    if (!held) return false;
    for (const p of held) if (inPiece(p, x, y)) return true;
    return false;
  };
}
