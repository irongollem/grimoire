/*
 * The widths and cells the region's detail is made of (frame 08), in metres. Everything that appears as a view narrows
 * is a share of one of these ramps, so it only grows as the width falls.
 */

/**
 * Beyond this width (metres) a view is the base land: no hamlets, tracks or fields, and the base grid itself. Below
 * it the window is refined and hamlets begin to appear, from none at this width.
 */
export const DETAIL_WIDTH = 176_000;
/**
 * The width of frame 08, the region the maintainer approved (about 169 km): at this width and every narrower one the
 * lists are all there and are drawn at full ink. Wider than it, up to `DETAIL_WIDTH`, they come in.
 */
export const FRAME_WIDTH = 169_000;
/** At this width and below the hamlets are as dense as they get. */
export const HAMLET_FULL = 20_000;
/** Fields appear below this width, from none, and are all there by `FIELDS_FULL`. */
export const FIELDS_WIDTH = DETAIL_WIDTH;
export const FIELDS_FULL = 12_000;
/** Brooks below the base land's brook size begin to appear under this width, from none, and are all there by `BROOKS_FULL`. */
export const BROOKS_WIDTH = DETAIL_WIDTH;
export const BROOKS_FULL = 20_000;
/** The least gathered flow (the canvas's units, a cell of average rain is about 1) a brook is drawn from at `BROOKS_FULL`. */
export const BROOKS_FLOOR = 1.5;
/** A hamlet is placed in each cell of this side (a little over 3 km), at most one. */
export const HAMLET_CELL = 3072;
/** A hamlet keeps this far from a settlement of the base land and from the sheet's edge. */
export const HAMLET_SPACING = 4000;
/** Nodes across a refined window, about: the lod is the coarsest that gives at least this many. Fine enough for the coast's bends. */
export const WINDOW_NODES = 160;
export const FINEST_LOD = 6;
/** The lod hamlets and fields read the ground at: a fixed one, so they are the same at every width. */
export const DETAIL_LOD = 9;
/** The most hamlets there can be in a cell, as a share of cells at full density. */
export const HAMLET_SHARE = 0.9;

/** 0 at `wide`, 1 at `narrow`, linear between (so it only grows as the width falls). */
export function densityAt(width: number, wide: number, narrow: number): number {
  const t = (wide - width) / (wide - narrow);
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

