/*
 * The numbers the land generator is made of (#1456, story 10): the base lattice, the units, and what the two
 * sliders (`landmass`, `broken`) come to. Metres from the sheet's centre, x east, y south.
 */
import type { TerrainProfile } from "@/mapwright/lib/terrain";
import { LAND_SHEET, type LandRecipe } from "@/mapwright/public/land";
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
