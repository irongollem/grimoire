/*
 * The numbers the land generator is made of (#1456, story 10): the base lattice, the units, and what the two
 * sliders (`landmass`, `broken`) come to. Metres from the sheet's centre, x east, y south.
 */
import type { TerrainProfile } from "@/mapwright/lib/terrain";
import {
  DEFAULT_REALMS,
  LAND_SHEET,
  MAX_REALMS,
  MIN_REALMS,
  type LandRecipe,
} from "@/mapwright/public/land";
import type { Rect } from "@/mapwright/public/types";

/** The whole land is made on a node every 2,048 m: the canvas's 5-unit cell (1.25 mile) is about 2 km. */
export const BASE_LOD = 11;
/** Nodes of sea kept round the sheet, so a coast never runs off the lattice and the flood has a rim of water. */
export const GRID_MARGIN = 8;
/** The sheet and its margin of sea, which the base grid covers. */
export const LAND_GRID_RECT: Rect = {
  x0: LAND_SHEET.x0 - GRID_MARGIN * (1 << BASE_LOD),
  y0: LAND_SHEET.y0 - GRID_MARGIN * (1 << BASE_LOD),
  x1: LAND_SHEET.x1 + GRID_MARGIN * (1 << BASE_LOD),
  y1: LAND_SHEET.y1 + GRID_MARGIN * (1 << BASE_LOD),
};

export const SHEET_W = LAND_SHEET.x1 - LAND_SHEET.x0;
export const SHEET_H = LAND_SHEET.y1 - LAND_SHEET.y0;

/** Metres a sea stroke pushes the ground below the water and a range stroke lifts its spine. */
export const SEA_DEPTH = 400;
export const RANGE_RISE = 3200;
/** Metres of height per canvas unit of ground (the canvas's E) and per unit of mountain. */
export const GROUND_METRES = 2600;
export const MOUNTAIN_METRES = 2800;

export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

/** 0 at or below `lo`, 1 at or above `hi`, smooth between. */
export function smoothstep(lo: number, hi: number, value: number): number {
  const t = clamp((value - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** What the sliders come to. `profile` is the kernel's; the rest the land's own proposal reads. */
export interface LandShape {
  profile: TerrainProfile;
  /** Added to the ground everywhere, in the canvas's units: more is more land. */
  bias: number;
  /** How strongly the ground rises towards the middle of the sheet: a continent's outline. */
  radial: number;
  /** The weight of the noise against the outline. */
  noise: number;
  /** The weight of the finer, island-making noise. */
  islands: number;
}

/**
 * Landmass 0 to 1 and broken 0 to 1. One continent is a strong outline under gentle noise; an archipelago is a
 * weak outline under strong noise with a finer grain (`gain`), so that the same amount of land is split in more
 * pieces. The bias is what keeps the share of land to the landmass slider whatever the break-up.
 */
export function shapeOf(recipe: Pick<LandRecipe, "landmass" | "broken">): LandShape {
  const landmass = clamp(recipe.landmass, 0, 1);
  const broken = clamp(recipe.broken, 0, 1);
  const radial = lerp(1.0, 0.2, broken);
  const noise = lerp(1, 1.35, broken);
  const islands = lerp(0.0, 0.16, broken);
  const bias = 0.11 + 0.3 * radial + 0.6 * (landmass - 0.5) + 0.04 * broken;
  return {
    profile: {
      top: 18,
      bottom: 5,
      relief: 1,
      gain: lerp(0.55, 0.68, broken),
      bias: 0,
      waterDepth: SEA_DEPTH,
      rise: RANGE_RISE,
      greenery: 0.5,
    },
    bias,
    radial,
    noise,
    islands,
  };
}

/**
 * What the five terrain and people sliders come to: one factor each, resolved here and nowhere else. Every factor is
 * written `1 + (v - 0.5) * k` (or a shift `(v - 0.5) * k`), so at the slider's default it is exactly 1 (or 0) and the
 * land is bit-identical to one made before the slider existed. Never a lerp that ends at the default.
 */
export interface Dials {
  /** Settled: a multiplier on how many settle. 0.15 empty, 1 default, 2 crowded. */
  people: number;
  /** Rugged: a multiplier on the mountains' strength. 0.2 to 1.8. */
  ridge: number;
  /** Wet: a multiplier on the rain the drainage gathers. 0.2 to 1.8. */
  rain: number;
  /** Wet: a multiplier on the share of bowls that hold a lake. 0.1 to 1.9. */
  lakes: number;
  /** Wooded: subtracted from how wet the ground must be to hold a wood. -0.12 to 0.12. */
  woodShift: number;
  /** Realms: the most realms that hold the land. */
  realms: number;
  /** Contested: how much history the borders have, 0 none. */
  contest: number;
}

/** The dials of a default recipe: nothing in the generator moves. */
export const NEUTRAL_DIALS: Dials = { people: 1, ridge: 1, rain: 1, lakes: 1, woodShift: 0, realms: DEFAULT_REALMS, contest: 0 };

export function dialsOf(recipe: Pick<LandRecipe, "settled" | "rugged" | "wet" | "wooded" | "realms" | "contested">): Dials {
  const settled = clamp(recipe.settled, 0, 1);
  const rugged = clamp(recipe.rugged, 0, 1);
  const wet = clamp(recipe.wet, 0, 1);
  const wooded = clamp(recipe.wooded, 0, 1);
  return {
    people: settled < 0.5 ? 1 - (1 - 2 * settled) * 0.85 : 1 + (2 * settled - 1) * 1.0,
    ridge: 1 + (rugged - 0.5) * 1.6,
    rain: 1 + (wet - 0.5) * 1.6,
    lakes: 1 + (wet - 0.5) * 1.8,
    woodShift: (wooded - 0.5) * 0.24,
    realms: clamp(Math.round(recipe.realms), MIN_REALMS, MAX_REALMS),
    contest: clamp(recipe.contested, 0, 1),
  };
}
