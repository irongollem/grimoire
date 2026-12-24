/*
 * How names are lettered on a painting (#1456, #1477), in three steps: the few most important keep a soft patch of
 * paper, the rest are full strong ink, and the small ones are small. A name with no patch is lit from the painting
 * itself (`lib/paint/fit.ts`), so this also says how strong that light is. The drawn map is not touched.
 */
import type { Op, PlacedLabel, Rgb } from "@/mapwright/lib/ink/types";

/** Close to the letters: one faint pass, one tight. */
const PATCH = [
  { halo: 9, alpha: 0.4 },
  { halo: 5, alpha: 0.72 },
];

/** How a town's and a land's names are lit: `reach` in sheet units, `passes` build the light up, `lift` is how far it goes to the paper's colour. */
export const NAME_LIGHT = {
  town: { reach: 2.6, passes: 5, lift: 0.7 },
  land: { reach: 2.8, passes: 5, lift: 0.72 },
} as const;

/** How many names keep a patch: a few, so a busy map does not fill up with them again. */
export const MOST_PATCHES = { town: 4, land: 8 } as const;

/** Gives the first `most` of the names that may have a patch theirs, in the order of `turn` (lower first, then as placed). */
export function patchNames(placed: readonly PlacedLabel[], turn: (label: PlacedLabel) => number | null, most: number): void {
  const turns = placed.flatMap((label) => {
    const at = turn(label);
    return at === null ? [] : [{ label, at }];
  });
  for (const { label } of turns.sort((a, b) => a.at - b.at).slice(0, most)) label.patched = true;
}

const luma = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;
/** A red name keeps its red: it is what says a capital or a landmark. */
const isRed = ([r, g, b]: Rgb) => r - Math.max(g, b) > 50;
/** A pale ink (woods, waters, realms) goes this far down on light paper; a dark one is left. */
const DEEPEN = 0.45;
const PALE = 60;

function strong(rgb: Rgb, paper: Rgb): Rgb {
  // At night the ink is the light one, and darkening it would lose it.
  if (luma(rgb) > luma(paper) || isRed(rgb) || Math.max(...rgb) <= PALE) return rgb;
  return [Math.round(rgb[0] * DEEPEN), Math.round(rgb[1] * DEEPEN), Math.round(rgb[2] * DEEPEN)];
}

const glyphsOf = (label: PlacedLabel, rgb: Rgb, alpha: number) =>
  label.glyphs.map(({ ch, x, y, cos, sin, scale }) => ({ t: "glyph" as const, text: ch, font: label.font, x, y, cos, sin, scale, rgb, alpha }));

/** The names of a lettering plate: the patches first, so none washes over another name, then every name in full ink. */
export function paintedNameOps(placed: readonly PlacedLabel[], paper: Rgb): Op[] {
  const patched = placed.filter((label) => label.patched);
  return [
    ...PATCH.flatMap(({ halo, alpha }) => patched.flatMap((label) => glyphsOf(label, paper, alpha).map((glyph) => ({ ...glyph, halo })))),
    ...placed.flatMap((label) => glyphsOf(label, strong(label.rgb, paper), 1)),
  ];
}

/** The letters of the names that have no patch: where the painting is lightened. */
export const lightOps = (placed: readonly PlacedLabel[], paper: Rgb): Op[] =>
  paintedNameOps(
    placed.filter((label) => !label.patched),
    paper,
  );

/**
 * The names a picture letters, and which are `left` off it. With `small` false the small ones go; their spots stay
 * empty, so every other name sits where the drawn map has it.
 */
export function withoutSmall(placed: readonly PlacedLabel[], small: boolean): { kept: PlacedLabel[]; left: string[] } {
  if (small) return { kept: [...placed], left: [] };
  const kept = placed.filter((label) => !label.small);
  // A name also lettered large is still on the picture.
  const on = new Set(kept.map((label) => label.text));
  return { kept, left: placed.filter((label) => label.small && !on.has(label.text)).map((label) => label.text) };
}
