/**
 * Where a room's card sits on the Atlas table (#1460, frame 06): just above the lit room, centred on it, flipped
 * below when there is no room above, and always inside what the cards leave free. Everything in the frame's own
 * pixels, recomputed from the map's pose, so the card follows pan and zoom.
 */
import { cellRectInImageFractions } from "@/lib/locations/gridCalibration";
import { keepInside } from "@/lib/locations/keepInside";
import type { Point, Rect, Size } from "@/lib/locations/mapPose";
import type { CellKey } from "@/types/dungeonMap.types";
import type { GridCalibration } from "@/types/location.types";

/** The room's bounding box in image fractions (0..1), from the cells of its region; null for a region with none. */
export function roomBoxFraction(
  cells: readonly CellKey[],
  calibration: GridCalibration,
  imageNaturalWidth: number,
  imageNaturalHeight: number,
): Rect | null {
  if (!cells.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const cell of cells) {
    const r = cellRectInImageFractions(cell, calibration, imageNaturalWidth, imageNaturalHeight);
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  if (!Number.isFinite(x0) || x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The map is placed at `tx`, `ty` and drawn at `scale`: an image-fraction box in the frame's pixels. */
export function boxInFrame(box: Rect, natural: Size, pose: { tx: number; ty: number; scale: number }): Rect {
  return {
    x: pose.tx + box.x * natural.width * pose.scale,
    y: pose.ty + box.y * natural.height * pose.scale,
    width: box.width * natural.width * pose.scale,
    height: box.height * natural.height * pose.scale,
  };
}

/**
 * The card's top-left corner. Above the room when the whole card fits between the free rect's top and the room;
 * otherwise below it; then shifted so no side leaves the free rect (a room at the map's edge, a narrow tablet).
 */
export function roomCardPosition(room: Rect, card: Size, free: Rect, gap: number): Point & { below: boolean } {
  const above = room.y - gap - card.height >= free.y;
  const top = above ? room.y - gap - card.height : room.y + room.height + gap;
  const centre = { x: room.x + room.width / 2, y: top + card.height / 2 };
  const move = keepInside(centre, { width: card.width / 2, height: card.height / 2 }, free);
  return { x: centre.x + move.x - card.width / 2, y: centre.y + move.y - card.height / 2, below: !above };
}
