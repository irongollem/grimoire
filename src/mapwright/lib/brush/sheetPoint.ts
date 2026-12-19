/*
 * The pointer's place on the sheet (#1456): the preview canvas shows `view`, centred on it, at whatever CSS size
 * it has, so a client point and a metre of the recipe differ by one scale and the two centres.
 */
import { SHEET_HEIGHT, SHEET_WIDTH } from "@/mapwright/public/ink";
import type { Point, View } from "@/mapwright/public/types";

/** `rect` is the canvas's CSS box, as `getBoundingClientRect` gives it. */
export function metresAt(
  view: View,
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): Point {
  // CSS pixels per metre, the same both ways: the canvas keeps the sheet's shape.
  const scale = rect.width / view.width;
  return [
    view.cx + (clientX - rect.left - rect.width / 2) / scale,
    view.cy + (clientY - rect.top - rect.height / 2) / scale,
  ];
}

/** The `viewBox`, in metres, of an svg laid over the sheet. */
export function sheetViewBox(view: View): string {
  const height = (view.width * SHEET_HEIGHT) / SHEET_WIDTH;
  return `${view.cx - view.width / 2} ${view.cy - height / 2} ${view.width} ${height}`;
}
