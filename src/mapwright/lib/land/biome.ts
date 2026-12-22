/*
 * What grows where: the biome from warmth and wetness, the way the canvas's `ground()` blends them, and what stands
 * on it. Pure functions of numbers, so the ink can colour at any zoom from the same two fields the grid holds.
 */
import { NEUTRAL_DIALS, type Dials } from "@/mapwright/lib/land/params";
import { BIOMES, type Biome } from "@/mapwright/public/land";

/** Warmth below which the ground is ice, then cold (tundra, taiga), mild (steppe, grass), and hot from `HOT`. */
export const ICE_BELOW = 0.13;
export const COLD_BELOW = 0.36;
export const HOT_FROM = 0.62;
/** Above this a mountain is bare rock above the tree line: nothing grows but what a tundra does. */
export const TREE_LINE = 0.75;

export const BIOME_INDEX: Record<Biome, number> = Object.fromEntries(BIOMES.map((name, i) => [name, i])) as Record<
  Biome,
  number
>;

/**
 * The biome of one point. `arid` and `frozen` are the brush's desert and ice (0..1, from the terrain point): past
 * a half they decide. `ridge` is how mountainous it is, 0..1.
 */
export function biomeOf(warmth: number, wetness: number, ridge: number, arid: number, frozen: number): Biome {
  if (frozen >= 0.5 && frozen >= arid) return "ice";
  if (arid >= 0.5) return "sand";
  if (warmth < ICE_BELOW) return "ice";
  let biome: Biome;
  if (warmth < COLD_BELOW) biome = wetness < 0.525 ? "tundra" : "taiga";
  else if (warmth < HOT_FROM) biome = wetness < 0.4 ? "steppe" : "grass";
  else if (wetness < 0.47) biome = "sand";
  else biome = wetness < 0.57 ? "savanna" : "jungle";
  if (ridge > TREE_LINE && biome !== "sand") return "tundra";
  return biome;
}

/** How likely a wood is: 1 when the ground is warm enough and wet enough, which the point's own cover then follows. */
export function woodiness(warmth: number, wetness: number, ridge: number, heightAbove: number, dials: Dials = NEUTRAL_DIALS): number {
  if (warmth <= 0.2 || ridge >= 0.27 || heightAbove <= 30) return 0;
  const need = warmth > 0.62 || warmth < 0.3 ? 0.6 : 0.555;
  const t = 0.5 + (wetness - (need - dials.woodShift)) * 12;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** 0 open, 1 broadleaf wood, 2 fir, 3 jungle: which wood stands where the cover is a wood (half or more). */
export function coverClassOf(cover: number, warmth: number, wetness: number): 0 | 1 | 2 | 3 {
  if (cover < 0.5) return 0;
  if (warmth < 0.3) return 2;
  if (warmth > HOT_FROM && wetness > 0.55) return 3;
  return 1;
}
