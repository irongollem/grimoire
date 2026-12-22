/**
 * The phone's details sheet (#1460, design 13, frames 17 and 18): three heights and where a drag lands. All in CSS px,
 * measured off the space the screen has between the app's top bar and bottom bar.
 */

export const SHEET_HEIGHTS = ["handle", "rest", "raised"] as const;
export type SheetHeight = (typeof SHEET_HEIGHTS)[number];

/** Just the grab strip: 2.25rem at the default font size (frame 17's handle with its air). */
export const HANDLE_PX = 36;
/** Frame 17: the sheet at rest takes 266 of the 726px between the bars; frame 18 raised leaves a strip of map. */
export const SHEET_FRACTION = { rest: 0.37, raised: 0.82 } as const;
/** How far ahead a flick carries the sheet, in ms of its release velocity. */
export const FLICK_LOOKAHEAD_MS = 180;
/** A pointer that moved less than this on the handle was a tap, not a drag. */
export const TAP_SLOP_PX = 6;

export function asSheetHeight(value: unknown): SheetHeight {
  return SHEET_HEIGHTS.find((h) => h === value) ?? "rest";
}

/** The sheet's height in px for a stop, given the space available. Never taller than the space, never under the handle. */
export function sheetPx(height: SheetHeight, available: number): number {
  if (height === "handle") return Math.min(HANDLE_PX, Math.max(0, available));
  return Math.max(HANDLE_PX, Math.round(available * SHEET_FRACTION[height]));
}

/** A dragged height held between the handle and the raised stop. */
export function clampSheetPx(px: number, available: number): number {
  return Math.min(sheetPx("raised", available), Math.max(HANDLE_PX, px));
}

/**
 * The stop a released drag settles on: the nearest to where the flick would carry the sheet.
 * `velocity` is px per ms, positive when the sheet is growing (the finger moving up).
 */
export function nearestHeight(px: number, velocity: number, available: number): SheetHeight {
  const aimed = clampSheetPx(px + velocity * FLICK_LOOKAHEAD_MS, available);
  let best: SheetHeight = "rest";
  let bestGap = Number.POSITIVE_INFINITY;
  for (const h of SHEET_HEIGHTS) {
    const gap = Math.abs(sheetPx(h, available) - aimed);
    if (gap < bestGap) {
      best = h;
      bestGap = gap;
    }
  }
  return best;
}

/** A tap or Enter on the handle: rest opens to raised, raised and the handle-only strip come back to rest. */
export function cycleHeight(height: SheetHeight): SheetHeight {
  return height === "rest" ? "raised" : "rest";
}

/** An arrow key: one stop taller (`1`) or shorter (`-1`), stopping at the ends. */
export function stepHeight(height: SheetHeight, direction: 1 | -1): SheetHeight {
  const next = SHEET_HEIGHTS.indexOf(height) + direction;
  return SHEET_HEIGHTS[Math.min(SHEET_HEIGHTS.length - 1, Math.max(0, next))] ?? height;
}
