/*
 * The square the DM frames to cut a battle map (#1456 story 17), in the recipe's metres. It is a whole number of
 * 5 ft squares a side.
 */
import type { Point } from "@/mapwright/public/types";

export interface CutFrame {
  cx: number;
  cy: number;
  /** Squares of 5 ft a side. */
  squares: number;
}

export const FEET_PER_SQUARE = 5;
export const METRES_PER_SQUARE = 1.524;
/** 60 ft. */
export const MIN_SQUARES = 12;
/** 400 ft. */
export const MAX_SQUARES = 80;
/** 120 ft. */
export const DEFAULT_SQUARES = 24;

export const clampSquares = (squares: number): number => Math.max(MIN_SQUARES, Math.min(MAX_SQUARES, Math.round(squares)));

/** The frame's top-left corner, the origin of the cut's cells. */
export const frameOrigin = ({ cx, cy, squares }: CutFrame): Point => [cx - (squares * METRES_PER_SQUARE) / 2, cy - (squares * METRES_PER_SQUARE) / 2];

/** The frame's outline, clockwise from the top left. */
export function frameRing(frame: CutFrame): Point[] {
  const [x, y] = frameOrigin(frame);
  const side = frame.squares * METRES_PER_SQUARE;
  return [[x, y], [x + side, y], [x + side, y + side], [x, y + side]];
}
