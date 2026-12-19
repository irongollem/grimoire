import { layGlyphs, offsetPath, pathOf, readable, slicePath } from "@/mapwright/lib/ink/textPath";
import type { LaidGlyph, Lettering, Path } from "@/mapwright/lib/ink/textPath";
import type { FontSpec } from "@/mapwright/lib/ink/types";

/** A name fills at most this much of its window. */
const FILL = 0.92;
/** How far the road under a lane's or track's straight name may stray from the name's chord, in ems. */
const LANE_SAG = 0.35;
/** Bends are told apart by this many steps of (1 - cosine of the sharpest turn between two letters). */
const BEND_STEPS = 400;
/** The share of a street stretch a long avenue's name is tracked out to fill, and the most it opens each gap, in ems. */
const STREET_SHARE = 0.7;
const STREET_SPREAD_MAX = 0.3;
/*
 * Where along a stretch a street's name is tried, nearest the middle first: a curved name takes the least bent of
 * them, a straight one the first that stays on its chord.
 */
export const STREET_WINDOWS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
/** The most a district's capitals are pushed apart to fill its span, in ems on top of the font's own. */
const SPREAD_MAX = 0.18;

export interface LinePath {
  path: Path;
  /** Units from the line's middle to its edge. */
  halfWidth: number;
  /** The line is wide enough for its name to sit in it. */
  centred: boolean;
}


export function straight(
  x: number,
  y: number,
  lettering: Lettering,
  font: FontSpec,
  { cos, sin, tracking } = { cos: 1, sin: 0, tracking: font.tracking },
): LaidGlyph[] | null {
  // A unit to spare at each end: a tilted path's length can round to less than the name laid on it.
  const half = lettering.width / 2 + 1;
  const [dx, dy] = [cos * half, sin * half];
  return layGlyphs(
    pathOf(
      readable([
        [x - dx, y - dy],
        [x + dx, y + dy],
      ]),
    ),
    lettering,
    font.size,
    tracking,
  );
}

/** The letters pushed apart to fill `length`, and the tracking that now lies between them. */
export function spread(lettering: Lettering, font: FontSpec, length: number, most = SPREAD_MAX) {
  const gaps = lettering.chars.length - 1;
  const room = gaps > 0 ? (length * FILL - lettering.width) / gaps : 0;
  const extra = Math.max(0, Math.min(room, most * font.size));
  const advances = lettering.advances.map((advance) => advance + extra);
  return {
    lettering: { ...lettering, advances, width: lettering.width + extra * gaps },
    tracking: font.tracking + extra,
  };
}

export function onLine(
  line: LinePath,
  at: number,
  side: number,
  lettering: Lettering,
  font: FontSpec,
  tracking = font.tracking,
): LaidGlyph[] | null {
  const window = lettering.width / FILL;
  if (window > line.path.length) return null;
  const start = Math.max(0, Math.min(line.path.length - window, at * line.path.length - window / 2));
  const middle = readable(slicePath(line.path, start, start + window));
  const beside = side * (line.halfWidth + 0.62 * font.size);
  return layGlyphs(pathOf(side === 0 ? middle : offsetPath(middle, beside)), lettering, font.size, tracking);
}

/**
 * A lane's or track's name, laid straight along the chord of its window, or null where the way under it strays
 * from that chord by more than the name can bear: a straight name over a curving lane would leave the lane.
 */
export function onChord(line: LinePath, at: number, side: number, lettering: Lettering, font: FontSpec): LaidGlyph[] | null {
  const window = lettering.width / FILL;
  if (window > line.path.length) return null;
  const start = Math.max(0, Math.min(line.path.length - window, at * line.path.length - window / 2));
  const piece = readable(slicePath(line.path, start, start + window));
  const [a, b] = [piece[0], piece[piece.length - 1]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length === 0) return null;
  const [cos, sin] = [dx / length, dy / length];
  const sag = Math.max(...piece.map(([x, y]) => Math.abs((x - a[0]) * sin - (y - a[1]) * cos)));
  if (sag > LANE_SAG * font.size) return null;
  const beside = side * (line.halfWidth + 0.62 * font.size);
  const x = (a[0] + b[0]) / 2 + sin * beside;
  const y = (a[1] + b[1]) / 2 - cos * beside;
  return straight(x, y, lettering, font, { cos, sin, tracking: font.tracking });
}

/** How sharply the sharpest neighbouring pair of letters turns, in steps. */
function bend(glyphs: readonly LaidGlyph[]): number {
  let worst = 0;
  for (let i = 1; i < glyphs.length; i++) {
    const turn = 1 - (glyphs[i - 1].cos * glyphs[i].cos + glyphs[i - 1].sin * glyphs[i].sin);
    if (turn > worst) worst = turn;
  }
  return Math.round(worst * BEND_STEPS);
}

/** A street's name along its curve: spread over the stretch, then plain; in each, the least bent window first. */
export function* curvedSpots(place: { lines: LinePath[]; minFactor: number }, lettering: Lettering, font: FontSpec) {
  for (const line of place.lines) {
    if (line.path.length < place.minFactor * lettering.width) continue;
    const sides = line.centred ? [0] : [1, -1];
    const wide = spread(lettering, font, (line.path.length * STREET_SHARE) / FILL, STREET_SPREAD_MAX);
    const close = { lettering, tracking: font.tracking };
    for (const set of wide.tracking > close.tracking ? [wide, close] : [close]) {
      const laid: { glyphs: LaidGlyph[]; bend: number }[] = [];
      for (const at of STREET_WINDOWS) {
        for (const side of sides) {
          const glyphs = onLine(line, at, side, set.lettering, font, set.tracking);
          if (glyphs) laid.push({ glyphs, bend: bend(glyphs) });
        }
      }
      laid.sort((a, b) => a.bend - b.bend);
      for (const { glyphs } of laid) yield glyphs;
    }
  }
}
