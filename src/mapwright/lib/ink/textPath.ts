/*
 * Text along a line (#1456), all in sheet units. A label is laid glyph by glyph on a window of its line, turned
 * to read left to right, and refused where the line bends too hard to be read.
 */
import type { Box, FontSpec, TextMeasurer } from "@/mapwright/lib/ink/types";
import { arcLengths } from "@/mapwright/lib/polyline";
import { graphemes, needsWholeRun, runsRightToLeft, wordsOf } from "@/mapwright/lib/ink/text";
import { direction } from "@/mapwright/lib/trig";
import type { Point } from "@/mapwright/public/types";

/** The cosine of the most two neighbouring letters may turn against each other, 14 degrees. */
const MIN_NEIGHBOUR_DOT = direction((14 * Math.PI) / 180)[0];
/** A letter turned further than this from upright (cosine) would be read upside down. */
const MIN_UPRIGHT = -0.05;

export interface Path {
  points: readonly Point[];
  lengths: number[];
  length: number;
}

export interface LaidGlyph {
  ch: string;
  x: number;
  y: number;
  cos: number;
  sin: number;
  /** Half the room the letter takes along its baseline, tracking included. */
  half: number;
}

export interface Lettering {
  chars: string[];
  /** Per letter, tracking included. */
  advances: number[];
  /** Without the tracking after the last letter. */
  width: number;
  /** The name as written, which `chars` may hold in laying order. */
  text: string;
}

export function pathOf(points: readonly Point[]): Path {
  const lengths = arcLengths(points);
  return { points, lengths, length: lengths.length > 0 ? lengths[lengths.length - 1] : 0 };
}

/**
 * The advances come from prefixes, so the font's kerning is kept. A script that joins or runs right to left is
 * cut into whole words instead (in reading order along the path), so its shaping survives.
 */
export function letter(text: string, font: FontSpec, measure: TextMeasurer): Lettering {
  const printed = font.caps ? text.toUpperCase() : text;
  if (needsWholeRun(printed)) return words(printed, font, measure);
  const chars = graphemes(printed);
  const advances: number[] = [];
  let prefix = "";
  let before = 0;
  let width = 0;
  for (const ch of chars) {
    prefix += ch;
    const after = measure.width(prefix, font);
    advances.push(after - before + font.tracking);
    width += after - before + font.tracking;
    before = after;
  }
  return { chars, advances, width: width - (chars.length > 0 ? font.tracking : 0), text: printed };
}

function words(text: string, font: FontSpec, measure: TextMeasurer): Lettering {
  const ordered = wordsOf(text);
  // The first word of a right to left name is its rightmost.
  const chars = runsRightToLeft(text) ? ordered.reverse() : ordered;
  const advances = chars.map((word) => measure.width(word, font) + font.tracking);
  const width = advances.reduce((sum, a) => sum + a, 0) - (chars.length > 0 ? font.tracking : 0);
  return { chars, advances, width, text };
}

function segmentAt(path: Path, s: number): number {
  let low = 0;
  let high = path.points.length - 2;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (path.lengths[mid + 1] < s) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function pointAt(path: Path, s: number): Point {
  const i = segmentAt(path, s);
  const [ax, ay] = path.points[i];
  const [bx, by] = path.points[i + 1];
  const span = path.lengths[i + 1] - path.lengths[i];
  const t = span > 0 ? Math.max(0, Math.min(1, (s - path.lengths[i]) / span)) : 0;
  return [ax + t * (bx - ax), ay + t * (by - ay)];
}

export function slicePath(path: Path, from: number, to: number): Point[] {
  const start = Math.max(0, from);
  const end = Math.min(path.length, to);
  const inner = path.points.filter((_, i) => path.lengths[i] > start && path.lengths[i] < end);
  return [pointAt(path, start), ...inner, pointAt(path, end)];
}

/** Turned so it is read left to right; a line that runs straight up and down is read upward. */
export function readable(points: Point[]): Point[] {
  const dx = points[points.length - 1][0] - points[0][0];
  const dy = points[points.length - 1][1] - points[0][1];
  const backwards = Math.abs(dx) > 1e-6 ? dx < 0 : dy > 0;
  return backwards ? [...points].reverse() : points;
}

/** Moved sideways; a positive `distance` is above a line that reads left to right. */
export function offsetPath(points: readonly Point[], distance: number): Point[] {
  return points.map(([x, y], i): Point => {
    const [ax, ay] = points[Math.max(0, i - 1)];
    const [bx, by] = points[Math.min(points.length - 1, i + 1)];
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.sqrt(dx * dx + dy * dy);
    return length > 0 ? [x + (dy / length) * distance, y - (dx / length) * distance] : [x, y];
  });
}

/** The part of the segment a-b inside the box, or null. */
export function clipSegment(a: Point, b: Point, box: Box): [Point, Point] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let from = 0;
  let to = 1;
  const sides: readonly [p: number, q: number][] = [
    [-dx, a[0] - box.x0],
    [dx, box.x1 - a[0]],
    [-dy, a[1] - box.y0],
    [dy, box.y1 - a[1]],
  ];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  if (from > to) return null;
  return [
    [a[0] + from * dx, a[1] + from * dy],
    [a[0] + to * dx, a[1] + to * dy],
  ];
}

/** The stretches of the line inside the box. */
export function clipPath(points: readonly Point[], box: Box): Point[][] {
  const out: Point[][] = [];
  let open: Point[] | null = null;
  for (let i = 1; i < points.length; i++) {
    const part = clipSegment(points[i - 1], points[i], box);
    if (!part) {
      open = null;
      continue;
    }
    const last: Point | undefined = open?.[open.length - 1];
    if (open && last && last[0] === part[0][0] && last[1] === part[0][1]) open.push(part[1]);
    else {
      open = [part[0], part[1]];
      out.push(open);
    }
  }
  return out;
}

/** The letters centred on the path, or null if it is too short or bends too hard under them. */
export function layGlyphs(path: Path, lettering: Lettering, size: number, tracking: number): LaidGlyph[] | null {
  if (path.points.length < 2 || lettering.width > path.length) return null;
  const glyphs: LaidGlyph[] = [];
  let s = (path.length - lettering.width) / 2;
  for (let i = 0; i < lettering.chars.length; i++) {
    const advance = lettering.advances[i];
    const mid = s + (advance - tracking) / 2;
    // The chord over the letter, not the segment under its middle: a vertex must not snap the angle.
    const reach = Math.max(advance, size) / 2;
    const [ax, ay] = pointAt(path, mid - reach);
    const [bx, by] = pointAt(path, mid + reach);
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (length === 0) return null;
    const cos = (bx - ax) / length;
    const sin = (by - ay) / length;
    const previous = glyphs[glyphs.length - 1];
    if (cos < MIN_UPRIGHT || (previous && previous.cos * cos + previous.sin * sin < MIN_NEIGHBOUR_DOT)) return null;
    const [x, y] = pointAt(path, mid);
    glyphs.push({ ch: lettering.chars[i], x, y, cos, sin, half: advance / 2 });
    s += advance;
  }
  return glyphs;
}
