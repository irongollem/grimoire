/*
 * What colour a culture lays over its roofs (#1456), so a people reads from a whole sheet at a phone's size and
 * under a night or a winter, where the roof wash has no colour of its own to tell them by (every roof is pale
 * snow or pale lamplight). Ink only: one thin fill over the roofs' own wash, nothing for the human roof.
 */
import { mix } from "@/mapwright/lib/ink/palette";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import type { Rgb } from "@/mapwright/lib/ink/types";
import type { Culture } from "@/mapwright/public/ink";

export interface Tint {
  rgb: Rgb;
  alpha: number;
}

/** Slate, leaf and thatch: the three roofs' colours by day. */
const SLATE: Rgb = [54, 66, 92];
const LEAF: Rgb = [96, 138, 86];
const THATCH: Rgb = [186, 160, 52];

/**
 * The tint of a culture's roofs, or null for the human one. A roof with no colour of its own (night, or under snow)
 * takes more, a city's roofs a little more still, as each is a few units across and the ink is all there is to read.
 */
export function roofTint(culture: Culture, mood: MoodSpec, city: number): Tint | null {
  if (culture === "human") return null;
  const { light, season } = mood.mood;
  const bare = light === "night" || season === "winter";
  // Night keeps the colour, darker: the lamplit town is dim, not grey.
  // Day's colour is cut with the hand's own ink, so an ink-only sheet is not given a paint it has not got.
  const dim = (c: Rgb): Rgb => (light === "night" ? mix(c, [12, 14, 26], 0.35) : mix(c, mood.deep, 0.2));
  if (culture === "dwarven") return { rgb: dim(SLATE), alpha: (bare ? 0.5 : 0.36) + 0.34 * city };
  if (culture === "elven") return { rgb: dim(LEAF), alpha: (bare ? 0.42 : 0.16) + 0.5 * city };
  return { rgb: dim(THATCH), alpha: (bare ? 0.4 : 0.16) + 0.42 * city };
}

/** A night's linework is pale lamplight for every people; each keeps its own hue in it, so a house outline tells slate, leaf and thatch apart. */
const NIGHT_INK: Record<Exclude<Culture, "human">, Rgb> = {
  dwarven: [132, 156, 208],
  elven: [150, 204, 140],
  halfling: [222, 184, 96],
};

/** In a city's height the outlines are most of what a house is; by day each people's are a dark of its own hue. */
const CITY_INK: Record<Exclude<Culture, "human">, Rgb> = {
  dwarven: [34, 42, 66],
  elven: [38, 66, 40],
  halfling: [92, 74, 20],
};

/**
 * The ink of a culture's house outlines and roof strokes, or null where the hand's own ink already tells the people
 * apart (the day's dark at a town's height, where each outline is long enough to be read for its shape).
 */
export function roofInk(culture: Culture, mood: MoodSpec, city: number): Rgb | null {
  if (culture === "human") return null;
  if (mood.mood.light === "night") return NIGHT_INK[culture];
  return city > 0.5 ? CITY_INK[culture] : null;
}
