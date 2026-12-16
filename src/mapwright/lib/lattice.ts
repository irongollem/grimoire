/*
 * The level-of-detail ladder. Level `lod` samples the world every 2^lod metres, on nodes at integer multiples
 * of that step from the origin. So every node of a level is also a node of all finer levels, exactly: powers of
 * two do not round. A view only picks which nodes are looked at.
 */
import type { Rect, View } from "@/mapwright/public/types";

/** Metres between nodes. lod is an integer from -30 to 30. */
export function stepOf(lod: number): number {
  return lod >= 0 ? 1 << lod : 1 / (1 << -lod);
}

/** The coarsest lod whose step is no more than `metres` (which must be above 0). No Math.log2: see README. */
export function lodForStep(metres: number): number {
  let lod = 0;
  while (lod < 30 && stepOf(lod + 1) <= metres) lod++;
  while (lod > -30 && stepOf(lod) > metres) lod--;
  return lod;
}

/** The lod that puts about one node under each pixel of a view drawn `pixelsWide` wide. */
export function lodForView(view: View, pixelsWide: number): number {
  return lodForStep(view.width / pixelsWide);
}

/** The index of the last node at or before a coordinate. */
export function nodeFloor(coord: number, lod: number): number {
  return Math.floor(coord / stepOf(lod));
}

/** The index of the first node at or after a coordinate. */
export function nodeCeil(coord: number, lod: number): number {
  return Math.ceil(coord / stepOf(lod));
}

/** The index of the nearest node. */
export function nodeRound(coord: number, lod: number): number {
  return Math.round(coord / stepOf(lod));
}

/** The rect a view covers at an aspect (width over height). */
export function viewRect(view: View, aspect: number): Rect {
  const halfW = view.width / 2;
  const halfH = halfW / aspect;
  return { x0: view.cx - halfW, y0: view.cy - halfH, x1: view.cx + halfW, y1: view.cy + halfH };
}

/** The smallest rect on the lod's nodes that holds `rect`. */
export function snapRect(rect: Rect, lod: number): Rect {
  const step = stepOf(lod);
  return {
    x0: nodeFloor(rect.x0, lod) * step,
    y0: nodeFloor(rect.y0, lod) * step,
    x1: nodeCeil(rect.x1, lod) * step,
    y1: nodeCeil(rect.y1, lod) * step,
  };
}
