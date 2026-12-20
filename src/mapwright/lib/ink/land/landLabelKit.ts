/*
 * What a land's lettering is made of (#1456, story 10, design 12 frames 07 and 08): the size each kind of name is
 * set at by how near the view is, the face and colour it takes from the hand, culture and mood, the cheap raster
 * of what the stamps cover (so a name can choose open ground over a mountain), and the ops that lay a placed name
 * on the sheet. A name's size is a rule of the view and nothing else: it is never shrunk to fit, a name that does
 * not fit is dropped.
 */
import { HALO_WIDTH } from "@/mapwright/lib/ink/labels";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { FontSet } from "@/mapwright/lib/ink/fonts";
import { canvasScale } from "@/mapwright/lib/ink/land/landStampKit";
import { mountainBoxes } from "@/mapwright/lib/ink/land/landMountains";
import { placeTrees } from "@/mapwright/lib/ink/land/landTrees";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import type { Box, FontSpec, LandLabelKind, OpSink, PlacedLabel, Rgb } from "@/mapwright/lib/ink/types";
import { lerp, smoothstep } from "@/mapwright/lib/town/params";

/** Units nothing is ever lettered below: smaller than this is not a name, it is a smudge. */
export const LEAST_SIZE = 8;
/** Units between a symbol and the name set beside it (more than a halo and the unit `straight` spares), and between two names. */
export const GAP = 4.5;
export const CLEARANCE = 2;
const HALO_ALPHA = 0.9;
/** The paper laid softly behind a name that sits on stamps: one wide faint pass, one close. */
const BEDS = [
  { width: 11, alpha: 0.28 },
  { width: 6.5, alpha: 0.62 },
] as const;

/** How near the view is, in the canvas's units: 1 is the whole land at the sheet's width. */
export const nearness = (draw: LandDraw): number => canvasScale(draw);

const ramp = (small: number, large: number, near: number): number => Math.max(LEAST_SIZE, lerp(small, large, smoothstep(1.2, 4, near)));

/** The face at another size, its tracking keeping the same share of the size. */
export function sizedFont(font: FontSpec, size: number): FontSpec {
  return { ...font, size, tracking: font.size > 0 ? (font.tracking * size) / font.size : 0 };
}

/** A village, a town, a city and a capital: where each begins to be named (a village only on a nearer view) and its size. */
const PLACE_SIZES = [
  { from: 1, small: 11, large: 15 },
  { from: 0, small: 15, large: 18.5 },
  { from: 0, small: 19, large: 23 },
  { from: 0, small: 25, large: 30 },
] as const;

/** The size a place of this tier is lettered at on a view this near, or null where it carries no name yet. */
export function placeSize(tier: number, near: number): number | null {
  const rule = PLACE_SIZES[tier];
  return rule && near >= rule.from ? ramp(rule.small, rule.large, near) : null;
}

/** A capital in capitals, a city in the bold face, a town in the plain one, a village in the small italic or lane face. */
export function placeFont(fonts: FontSet, tier: number, size: number): FontSpec {
  if (tier >= 3) return sizedFont({ ...fonts.landmark, caps: true, tracking: fonts.landmark.tracking + 0.06 * fonts.landmark.size }, size);
  if (tier === 2) return sizedFont(fonts.landmark, size);
  return sizedFont(tier === 1 ? fonts.square : fonts.street.lane, size);
}

export const hamletSize = (near: number): number => ramp(10, 12, near);
export const hamletFont = (fonts: FontSet, size: number): FontSpec => sizedFont(fonts.street.trail, size);

/** The sea, a range, a wood, a river, a pass or a ruin: italic and tracked as the town's water, each at its own size. */
export const SIZE_RULES = {
  sea: { small: 23, large: 30, track: 0.3 },
  peak: { small: 15, large: 19, track: 0.16 },
  range: { small: 17, large: 22, track: 0.2 },
  wood: { small: 15, large: 19, track: 0.12 },
  desert: { small: 16, large: 21, track: 0.18 },
  river: { small: 13, large: 17, track: 0.14 },
  mark: { small: 11, large: 13, track: 0.04 },
} as const;
export type FeatureLook = keyof typeof SIZE_RULES;

export function featureSize(look: FeatureLook, near: number): number {
  const { small, large } = SIZE_RULES[look];
  return ramp(small, large, near);
}

/** The water's italic face at `size`, tracked as the look asks and never tighter than the face itself. */
export function featureFont(fonts: FontSet, look: FeatureLook, size: number): FontSpec {
  const base = look === "mark" ? fonts.street.lane : fonts.water;
  const em = Math.max(base.size > 0 ? base.tracking / base.size : 0, SIZE_RULES[look].track);
  return { ...sizedFont(base, size), tracking: em * size };
}

/** A realm's name: the district face, wide set, never tighter than a fifth of an em. */
export function realmFont(fonts: FontSet, size: number): FontSpec {
  const base = fonts.district;
  const em = Math.max(base.size > 0 ? base.tracking / base.size : 0, 0.22);
  return { ...sizedFont(base, size), tracking: em * size };
}

/** The tone of a name by what it names: the water's for the sea and the rivers, a wood's green, a desert's straw. */
export function featureRgb(draw: LandDraw, kind: "sea" | "river" | "peak" | "range" | "wood" | "desert" | "mark"): Rgb {
  const { mood, hand } = draw;
  if (kind === "sea" || kind === "river") return mood.tones.water;
  const mixed = (tint: Rgb, share: number): Rgb => [
    Math.round(hand.ink[0] + (tint[0] - hand.ink[0]) * share),
    Math.round(hand.ink[1] + (tint[1] - hand.ink[1]) * share),
    Math.round(hand.ink[2] + (tint[2] - hand.ink[2]) * share),
  ];
  if (kind === "wood") return mixed(mood.pigment("green"), 0.5);
  if (kind === "desert") return mixed(mood.pigment("straw"), 0.35);
  return hand.ink;
}

/** Units of a cell of the stamp raster. */
const CELL = 10;

/** How much of a box the stamps cover, 0..1: read off a raster of the mountains and the trees of this view. */
export type StampLoad = (box: Box) => number;

/** A raster of the boxes marked, read back as the share of any box that is covered. */
function rasterOf(draw: LandDraw, mark: (cover: (box: Box) => void) => void): StampLoad {
  const { width, height } = draw.sheet;
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cells = new Uint8Array(cols * rows);
  mark((box) => {
    const c0 = Math.max(0, Math.floor(box.x0 / CELL));
    const c1 = Math.min(cols - 1, Math.floor(box.x1 / CELL));
    const r0 = Math.max(0, Math.floor(box.y0 / CELL));
    const r1 = Math.min(rows - 1, Math.floor(box.y1 / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells[r * cols + c] = 1;
  });
  return (box) => {
    const c0 = Math.max(0, Math.floor(box.x0 / CELL));
    const c1 = Math.min(cols - 1, Math.floor(box.x1 / CELL));
    const r0 = Math.max(0, Math.floor(box.y0 / CELL));
    const r1 = Math.min(rows - 1, Math.floor(box.y1 / CELL));
    let covered = 0;
    let total = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        total++;
        covered += cells[r * cols + c];
      }
    }
    return total > 0 ? covered / total : 0;
  };
}

export function stampLoad(draw: LandDraw): StampLoad {
  return rasterOf(draw, (cover) => {
    for (const box of mountainBoxes(draw)) cover(box);
    for (const row of placeTrees(draw)) {
      for (const tree of row.trees) if (!tree.lone) cover({ x0: tree.x - tree.z, y0: tree.y - tree.z, x1: tree.x + tree.z, y1: tree.y + tree.z });
    }
  });
}

/** How much of a box the mountains and hills alone cover: what a realm's name is kept off. */
export const peakLoad = (draw: LandDraw): StampLoad =>
  rasterOf(draw, (cover) => {
    for (const box of mountainBoxes(draw)) cover(box);
  });

/** A realm's name lies over open ground and takes one thin bed; a place, a feature or a mark sits on stamps and takes both. */
const REALM_BED = [{ width: 7, alpha: 0.34 }] as const;
const bedsOf = (kind: LandLabelKind): readonly { width: number; alpha: number }[] =>
  kind === "realm" ? REALM_BED : kind === "place" || kind === "feature" || kind === "mark" ? BEDS : [];

/** Letters this many font sizes apart or less are of one line, a space between words included. */
const SAME_LINE = 2.5;

/** The ground between each two neighbouring letters of a line, a quad as tall as the letters. */
export function gapsOf(label: PlacedLabel): number[][] {
  const out: number[][] = [];
  for (let i = 1; i < label.glyphs.length; i++) {
    const a = label.glyphs[i - 1];
    const b = label.glyphs[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const size = label.font.size * a.scale;
    // Ahead along the letter's own way, and not a line below it.
    if (dx * a.cos + dy * a.sin > SAME_LINE * size || Math.abs(dy * a.cos - dx * a.sin) > 0.5 * size) continue;
    const nx = -a.sin * size * 0.5;
    const ny = a.cos * size * 0.5;
    out.push([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny]);
  }
  return out;
}

/**
 * The halo lifts the linework on the "ink" layer, so call this after everything else drawn there; the paint carries
 * on behind the letters, which go on "letters". A name of a place, a feature or a mark also gets a soft bed of paper
 * there, since lifting the ink alone leaves the stamps' colour under it; a realm's, over open ground, a thinner one.
 */
export function landLabelOps(placed: readonly PlacedLabel[], sink: OpSink, paper: Rgb): void {
  const glyphsOf = (label: PlacedLabel) =>
    label.glyphs.map(({ ch, x, y, cos, sin, scale }) => ({ t: "glyph" as const, text: ch, font: label.font, x, y, cos, sin, scale, rgb: label.rgb }));
  for (const label of placed) {
    for (const glyph of glyphsOf(label)) sink.push("ink", { ...glyph, alpha: HALO_ALPHA, halo: HALO_WIDTH, erase: true });
    // A realm's name is tracked wide, so its letters' halos leave gaps a border's dashes show through: close them.
    if (label.kind === "realm") {
      const gaps = gapsOf(label);
      if (gaps.length) sink.push("ink", { t: "fill", shape: shapeOf(gaps, true), rgb: paper, alpha: HALO_ALPHA, erase: true });
    }
    for (const { width, alpha } of bedsOf(label.kind as LandLabelKind)) for (const glyph of glyphsOf(label)) sink.push("letters", { ...glyph, rgb: paper, alpha, halo: width });
  }
  // After every bed of paper, so one name's halo never washes over another's letters.
  for (const label of placed) for (const glyph of glyphsOf(label)) sink.push("letters", { ...glyph, alpha: label.alpha });
}
