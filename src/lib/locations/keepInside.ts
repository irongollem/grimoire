/**
 * How far to move a label so all of it stays inside a rect (#1460: the route's chip on a phone, whose free rect is
 * narrow). Everything in the frame's own pixels. A label wider than the rect is centred on it rather than cut on one
 * side only.
 */
import type { Point, Rect, Size } from "./mapPose";

function shift(centre: number, half: number, start: number, room: number): number {
  if (half * 2 >= room) return start + room / 2 - centre;
  return Math.max(start + half - centre, Math.min(start + room - half - centre, 0));
}

export function keepInside(centre: Point, half: Size, bounds: Rect): Point {
  return {
    x: shift(centre.x, half.width, bounds.x, bounds.width),
    y: shift(centre.y, half.height, bounds.y, bounds.height),
  };
}
