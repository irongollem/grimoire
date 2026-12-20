/*
 * How large a map label is lettered. A label stands inside one square, so it is measured: set at its usual size,
 * shrunk while it is too wide, and no smaller than can still be read. Shared by the editor, the bake and the battle
 * map cut from a town (#1456), which leaves out a name that does not fit even at the smallest size.
 */

/** Shares of a square's side: the usual letter height, the smallest legible one, and the width a label may take. */
export const LABEL_SIZE = 0.16;
export const LABEL_SMALLEST = 0.11;
const LABEL_ROOM = 0.9375;

/** The width of `text` in the label's face at `px`. */
export type MeasureLabel = (text: string, px: number) => number;

export const labelRoom = (square: number): number => square * LABEL_ROOM;

export const labelFont = (px: number): string => `bold ${px}px sans-serif`;

/** The size in pixels `text` fits a square of `square` pixels at, or null when even the smallest is too wide. */
export function fitLabel(measure: MeasureLabel, text: string, square: number): number | null {
  const size = square * LABEL_SIZE;
  const width = measure(text, size);
  if (width <= labelRoom(square)) return size;
  const shrunk = (size * labelRoom(square)) / width;
  return shrunk >= square * LABEL_SMALLEST ? shrunk : null;
}

/** Measures on a canvas, leaving its font as it was set. */
export function canvasMeasure(ctx: { font: string; measureText: (text: string) => { width: number } }): MeasureLabel {
  return (text, px) => {
    const before = ctx.font;
    ctx.font = labelFont(px);
    const { width } = ctx.measureText(text);
    ctx.font = before;
    return width;
  };
}
