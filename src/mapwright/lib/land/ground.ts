/*
 * The ground of a land (#1456, story 10): height, mountains, warmth, wetness, biome and cover at any point, any
 * lod, as pure functions of position. The seed's height is one proposal handed to `compileTerrain`, so the DM's
 * brush (sea, land, range, forest, desert, ice) outranks it: brush, pins, sliders, seed.
 */
import { direction } from "@/mapwright/lib/trig";
import { fbm, type FbmSpec } from "@/mapwright/lib/noise";
import { rand01, stage } from "@/mapwright/lib/hash";
import { biomeOf, BIOME_INDEX, coverClassOf, woodiness } from "@/mapwright/lib/land/biome";
import { warmthOf, weather, wetnessOf } from "@/mapwright/lib/land/climate";
import {
  clamp,
  GROUND_METRES,
  lerp,
  MOUNTAIN_METRES,
  SHEET_H,
  SHEET_W,
  shapeOf,
  smoothstep,
} from "@/mapwright/lib/land/params";
import { compileStrokes } from "@/mapwright/lib/strokes";
import { compileTerrain, type Proposal, type Terrain } from "@/mapwright/lib/terrain";
import type { LandRecipe } from "@/mapwright/public/land";

const TILT = stage("land.tilt");
const SPLIT = stage("land.islands");
const BROAD = stage("land.broad");
const RIDGE = stage("land.ridge");
const MASS = stage("land.mass");
const OUTLINE = stage("land.outline");

/** The slow octave sums the outline and the mountains lean on. */
const ISLAND_SPEC: FbmSpec = { top: 15, bottom: 12, gain: 0.6 };
const BROAD_SPEC: FbmSpec = { top: 18, bottom: 17, gain: 0.6 };
const OUTLINE_SPEC: FbmSpec = { top: 18, bottom: 16, gain: 0.7 };
const RIDGE_SPEC: FbmSpec = { top: 17, bottom: 15, gain: 0.5 };
const MASS_SPEC: FbmSpec = { top: 17, bottom: 17, gain: 1 };
/** What turns the octave sums into the ranges the canvas had (`1 - |2n - 1|` of a 0..1 noise). */
const NOISE_TO_CANVAS = 0.3;
const RIDGE_SHARP = 2.1;

/**
 * The outline. The land fades to sea past a superellipse (squares and fourth roots only) whose radius wanders with a
 * slow noise of position, so the coast is a continent's: a bay here, a peninsula there, never a ruled line, and
 * sea all round. `OUTLINE_R` is the radius at the middle landmass, as a share of the sheet's half width (the
 * landmass slider moves it), `OUTLINE_WANDER` how far the noise pulls it.
 */
const OUTLINE_R = 0.8;
const OUTLINE_PER_LANDMASS = 0.2;
const OUTLINE_WANDER = 0.8;
const OUTLINE_FADE = 0.1;
const EDGE_DROP = 1.0;
/**
 * The share of the sheet's width, from its edge, that is sea whatever the seed says (the frame keeps a margin of
 * water), and the share over which the ground then comes up from RIM_SEA to what the seed made.
 */
export const RIM = 0.065;
const RIM_RISE = 0.03;
const RIM_SEA = -0.3;

/** What the land knows about one point, the brush included. */
export interface LandSample {
  /** Metres above the sea. */
  height: number;
  ridge: number;
  warmth: number;
  wetness: number;
  /** Index into BIOMES. */
  biome: number;
  /** Index into COVERS. */
  cover: number;
}

export interface LandGround {
  terrain: Terrain;
  /** The finished sample of one point at `lod`; node values never change with the lod they are asked at. */
  sample(x: number, y: number, lod: number): LandSample;
}

/** What the proposal worked out at the last point, read straight after the terrain answered for it. */
interface Stash {
  ridge: number;
  warmBase: number;
  wetBase: number;
}

export function landGround(recipe: LandRecipe): LandGround {
  const { seed } = recipe;
  const shape = shapeOf(recipe);
  const [dirX, dirY] = direction(rand01(seed, TILT, 1, 1) * 2 * Math.PI);
  const stash: Stash = { ridge: 0, warmBase: 0, wetBase: 0 };

  const propose: Proposal = (point, x, y, lod) => {
    // The terrain handed over its own finished octave sum: the continent's grain.
    const grain = point.height;
    const ux = x / SHEET_W;
    const uy = y / SHEET_H;
    const away = Math.sqrt(ux * ux + uy * uy);
    const broad = fbm(seed, BROAD, x, y, BROAD_SPEC, lod);
    // How far from the middle the sheet's land may reach here: a finished noise of the point's own, no warp.
    const a = 2 * ux;
    const b = 2 * uy;
    const a2 = a * a;
    const b2 = b * b;
    const reach = Math.sqrt(Math.sqrt(a2 * a2 + b2 * b2));
    const radius = OUTLINE_R + OUTLINE_PER_LANDMASS * (clamp(recipe.landmass, 0, 1) - 0.5) + OUTLINE_WANDER * fbm(seed, OUTLINE, x, y, OUTLINE_SPEC, lod);
    const fade = smoothstep(0, OUTLINE_FADE, reach - radius);
    const inset = Math.min(0.5 - Math.abs(ux), 0.5 - Math.abs(uy));
    const split = shape.islands > 0 ? fbm(seed, SPLIT, x, y, ISLAND_SPEC, lod) : 0;
    const raised =
      NOISE_TO_CANVAS * shape.noise * (grain + 0.35 * broad) +
      shape.islands * split +
      shape.bias -
      shape.radial * away +
      0.3 * (dirX * ux + dirY * uy) -
      EDGE_DROP * fade;
    // Whatever the sliders and the fade came to, the rim of the sheet is sea.
    const ground = lerp(RIM_SEA, raised, smoothstep(RIM, RIM + RIM_RISE, inset));

    const line = clamp(RIDGE_SHARP * fbm(seed, RIDGE, x, y, RIDGE_SPEC, lod), -1, 1);
    const spine = 1 - Math.abs(line);
    const s2 = spine * spine;
    const s4 = s2 * s2;
    const power = s4 * Math.sqrt(spine);
    const strength = 0.45 + clamp(0.5 + 0.7 * fbm(seed, MASS, x, y, MASS_SPEC, lod), 0, 1);
    const inland = smoothstep(0.02, 0.13, ground);
    const mountain = power * inland * strength;

    const climate = weather(seed, recipe.climate, x, y, lod);
    const finished = ground * GROUND_METRES + mountain * MOUNTAIN_METRES;
    stash.ridge = clamp(mountain, 0, 1);
    stash.warmBase = climate.warmth;
    stash.wetBase = climate.wetness;
    point.height = finished;
    const warmth = warmthOf(climate.warmth, finished, stash.ridge);
    const wetness = wetnessOf(climate.wetness, finished);
    point.cover = woodiness(warmth, wetness, stash.ridge, finished);
  };

  const terrain = compileTerrain(
    { seed, profile: shape.profile, strokes: recipe.strokes, pins: [] },
    propose,
  );
  // A range stroke's spine, read on its own: a probe at height 0 climbs by exactly rise * spine.
  const ranges = compileStrokes(
    recipe.strokes.filter((stroke) => stroke.kind === "range"),
    { waterDepth: shape.profile.waterDepth, rise: shape.profile.rise },
  );

  function sample(x: number, y: number, lod: number): LandSample {
    const at = terrain.at(x, y, lod);
    const height = at.height;
    let ridge = height > 0 ? stash.ridge : 0;
    if (height > 0 && recipe.strokes.length > 0) {
      const probe = { height: 0, cover: 0, clear: 0, arid: 0, frozen: 0 };
      ranges.apply(probe, x, y);
      ridge = Math.max(ridge, clamp(probe.height / shape.profile.rise, 0, 1));
    }
    const warmth = warmthOf(stash.warmBase, height, ridge);
    const wetness = wetnessOf(stash.wetBase, height);
    const biome = biomeOf(warmth, wetness, ridge, at.arid, at.frozen);
    return {
      height,
      ridge,
      warmth,
      wetness,
      biome: BIOME_INDEX[biome],
      cover: height > 0 ? coverClassOf(at.cover, warmth, wetness) : 0,
    };
  }

  return { terrain, sample };
}
