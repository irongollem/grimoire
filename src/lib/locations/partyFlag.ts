import type { Point, Rect } from "@/lib/locations/mapPose";

/** The flag's height plus the half of its label that rises above the pole's top, in the frame's own pixels. */
export const FLAG_HEADROOM = 64;

/**
 * The party's flag stands above its pin. When the pin is so near the top of the room the map has (under the phone's
 * top row) that the flag and its label would be cut off, it hangs below the pin instead. A pin outside the free rect
 * is not on screen at all, so nothing flips for it.
 */
export function flagBelow(pin: Point | null, keep: Rect | null): boolean {
  if (!pin || !keep) return false;
  const inside = pin.y >= keep.y && pin.y <= keep.y + keep.height && pin.x >= keep.x && pin.x <= keep.x + keep.width;
  return inside && pin.y - FLAG_HEADROOM < keep.y;
}
