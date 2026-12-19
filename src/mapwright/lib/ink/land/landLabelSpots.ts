/*
 * Where a land's name may go (#1456, story 10): the spots of each form, nearest the wish first. A name beside a
 * symbol (right, then left, below, above, then the corners and a little further out), a name centred on a point that
 * may drift to open water or ground, a realm's name across its long axis, and a river's along its course, set
 * beside the line and never on it. The glyphs come back laid, un-jittered; the placer jitters and checks them.
 */
import { GAP } from "@/mapwright/lib/ink/land/landLabelKit";
import { STREET_WINDOWS, onLine, straight } from "@/mapwright/lib/ink/streetSpots";
import type { LinePath } from "@/mapwright/lib/ink/streetSpots";
import type { LaidGlyph, Lettering } from "@/mapwright/lib/ink/textPath";
import type { Box, FontSpec } from "@/mapwright/lib/ink/types";

export type Spots = Generator<LaidGlyph[] | null>;

/** A name beside a symbol's box: on the side, then the corners, then the same again a little further out. */
export function* besideSpots(box: Box, lettering: Lettering, font: FontSpec): Spots {
  const w = lettering.width;
  const s = font.size;
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  for (const out of [GAP, GAP * 3]) {
    const right = box.x1 + out + w / 2;
    const left = box.x0 - out - w / 2;
    const below = box.y1 + out + s * 0.6;
    const above = box.y0 - out - s * 0.6;
    for (const [x, y] of [
      [right, cy],
      [left, cy],
      [cx, below],
      [cx, above],
      [right, below],
      [left, below],
      [right, above],
      [left, above],
    ]) {
      yield straight(x, y, lettering, font);
    }
  }
}

/** The shifts a point's name may take: (across, down) in names and lines, the least shift first. */
const DRIFT: readonly (readonly [number, number])[] = [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.6, -0.6]
  .flatMap((dx) => [0, 1, -1, 2, -2, 3, -3, 4, -4].map((dy) => [dx, dy] as const))
  .sort((a, b) => a[0] * a[0] + (a[1] * 0.25) * (a[1] * 0.25) - (b[0] * b[0] + (b[1] * 0.25) * (b[1] * 0.25)));

/** A name centred on a point, drifting from it as little as it must. */
export function* centredSpots(x: number, y: number, lettering: Lettering, font: FontSpec): Spots {
  for (const [dx, dy] of DRIFT) yield straight(x + dx * lettering.width, y + dy * font.size * 1.15, lettering, font);
}

/**
 * A realm's name across its long axis: along it and across it from the wished-for centre, the least shift first;
 * then the same at the gentler leans `axes` lists, so a realm whose land will not take the steep one is still named.
 * A name of two `lines` is set one over the other about the same centre.
 */
export function* axisSpots(x: number, y: number, axes: readonly (readonly [number, number])[], lines: readonly Lettering[], font: FontSpec): Spots {
  yield* leant(DRIFT, x, y, axes, lines, font);
}

/** Far shifts, for a name that every near spot would lay across a mountain: up to 1.6 widths along and twelve lines off. */
const AFIELD: readonly (readonly [number, number])[] = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8, 1, -1, 1.2, -1.2, 1.6, -1.6]
  .flatMap((dx) => [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 9, -9, 12, -12].map((dy) => [dx, dy] as const))
  .sort((a, b) => a[0] * a[0] + (a[1] * 0.25) * (a[1] * 0.25) - (b[0] * b[0] + (b[1] * 0.25) * (b[1] * 0.25)));

/** `axisSpots` searched wider, at the same leans. */
export function* afieldSpots(x: number, y: number, axes: readonly (readonly [number, number])[], lines: readonly Lettering[], font: FontSpec): Spots {
  yield* leant(AFIELD, x, y, axes, lines, font);
}

function* leant(shifts: readonly (readonly [number, number])[], x: number, y: number, axes: readonly (readonly [number, number])[], lines: readonly Lettering[], font: FontSpec): Spots {
  const width = Math.max(...lines.map((line) => line.width));
  for (const [cos, sin] of axes) {
    for (const [dx, dy] of shifts) {
      const along = dx * width;
      const laid = lines.map((line, i) => {
        const down = dy * font.size * 1.3 + (i - (lines.length - 1) / 2) * font.size * 1.15;
        return straight(x + cos * along - sin * down, y + sin * along + cos * down, line, font, { cos, sin, tracking: font.tracking });
      });
      yield laid.every((glyphs) => glyphs !== null) ? laid.flatMap((glyphs) => glyphs ?? []) : null;
    }
  }
}

/** A river's name beside its line: each stretch from the middle outward, each side, above first. */
export function* alongSpots(lines: readonly LinePath[], lettering: Lettering, font: FontSpec): Spots {
  for (const line of lines) {
    for (const at of STREET_WINDOWS) {
      for (const side of [1, -1]) yield onLine(line, at, side, lettering, font);
    }
  }
}
