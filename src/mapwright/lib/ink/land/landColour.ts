/*
 * The colour of a land (#1456, story 10, design 12 frame 10), as pure functions of numbers: the canvas's `ground()`
 * blend of warmth and wetness, the eight biomes' own tones where the brush has decided, the rock a mountain shows,
 * and what a mood does to all of it. The ground raster calls these once per node of the grid, never per pixel.
 */
import { biomeOf } from "@/mapwright/lib/land/biome";
import { graded, greened, type MoodSpec } from "@/mapwright/lib/ink/moods";
import type { Rgb } from "@/mapwright/lib/ink/types";
import { BIOMES, type Biome } from "@/mapwright/public/land";

/** The canvas's paints, one per ground (`LUSH` is the wetter grass). */
export const ICE: Rgb = [233, 238, 236];
export const TUNDRA: Rgb = [192, 196, 166];
export const TAIGA: Rgb = [150, 170, 132];
export const STEPPE: Rgb = [214, 198, 134];
export const GRASS: Rgb = [188, 198, 130];
export const LUSH: Rgb = [150, 176, 112];
export const SAND: Rgb = [236, 192, 122];
export const SAVANNA: Rgb = [208, 192, 112];
export const JUNGLE: Rgb = [122, 166, 104];
/** What a mountain shows through the ground. */
export const ROCK: Rgb = [176, 158, 138];

/** The tone a biome is painted in when the brush, not the climate, chose it. */
export const BIOME_TONE: Record<Biome, Rgb> = {
  ice: ICE,
  tundra: TUNDRA,
  taiga: TAIGA,
  grass: GRASS,
  steppe: STEPPE,
  sand: SAND,
  savanna: SAVANNA,
  jungle: JUNGLE,
};

/** Ridge 0..1 to the share of rock: a hill is still ground, a mountain is nearly all rock. */
const ROCK_PER_RIDGE = 1.35;

function blend(a: Rgb, b: Rgb, amount: number): Rgb {
  const f = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * The ground of a climate, the canvas's own blend. The seams sit where the generator's biomes change (warmth .13,
 * .36 and .62; wetness .525, .4 and .47 / .57), so a tone and a biome never disagree about which side of one a
 * point is on.
 */
export function climateTone(warmth: number, wetness: number): Rgb {
  const cold = blend(TUNDRA, TAIGA, (wetness - 0.4) / 0.25);
  const mild = wetness < 0.5 ? blend(STEPPE, GRASS, (wetness - 0.3) / 0.2) : blend(GRASS, LUSH, (wetness - 0.5) / 0.2);
  const hot = wetness < 0.5 ? blend(SAND, SAVANNA, (wetness - 0.42) / 0.1) : blend(SAVANNA, JUNGLE, (wetness - 0.5) / 0.14);
  if (warmth < 0.15) return blend(ICE, cold, (warmth - 0.1) / 0.07);
  if (warmth < 0.42) return blend(cold, mild, (warmth - 0.3) / 0.12);
  return blend(mild, hot, (warmth - 0.56) / 0.12);
}

/** How green a tone is, 0 (sand, steppe, ice) to 1 (jungle): the share of it a spring or an autumn changes. */
function greenness(c: Rgb): number {
  const green = Math.min(1, Math.max(0, (c[1] - c[0] + 14) / 40));
  // Ice and snow are pale, whatever their tint.
  const pale = Math.min(1, Math.max(0, (Math.min(c[0], c[1], c[2]) - 200) / 32));
  return green * (1 - pale);
}

/** What a land lies under at a point: how much snow in a winter, less in the warm country and on the high rock more. */
function snowShare(mood: MoodSpec, warmth: number, ridge: number): number {
  if (mood.snow <= 0) return 0;
  const warm = warmth < 0.45 ? 0 : warmth > 0.8 ? 1 : (warmth - 0.45) / 0.35;
  const share = mood.snow * (1 - 0.7 * warm) + 0.25 * ridge;
  return share > 1 ? 1 : share;
}

export interface NodeGround {
  warmth: number;
  wetness: number;
  ridge: number;
  /** Index into BIOMES. */
  biome: number;
}

/**
 * The colour of one node's ground under a mood: the climate's blend (the biome's own tone where the brush
 * overrode it), the rock of a mountain, the season's greens, the snow of a winter, the light.
 */
export function landTone(node: NodeGround, mood: MoodSpec): Rgb {
  const natural = biomeOf(node.warmth, node.wetness, node.ridge, 0, 0);
  const biome = BIOMES[node.biome] ?? natural;
  let tone = biome === natural ? climateTone(node.warmth, node.wetness) : BIOME_TONE[biome];
  tone = blend(tone, ROCK, node.ridge * ROCK_PER_RIDGE);
  const { season, light } = mood.mood;
  if (season === "spring" || season === "autumn") tone = blend(tone, greened(season, tone), greenness(tone));
  tone = graded(light, tone);
  // The snow tone is lit already, so it goes on after the light.
  return season === "winter" ? blend(tone, mood.snowTone, snowShare(mood, node.warmth, node.ridge)) : tone;
}

/** The alpha a node's wash is laid at: the cold ground takes the paint thicker. */
export function landAlpha(warmth: number): number {
  return warmth < 0.15 ? 0.8 : 0.62;
}
