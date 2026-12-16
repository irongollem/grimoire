/*
 * The ground of a Mapwright sheet, sampled at world coordinates with a level of detail (#1456). Precedence is
 * brush > pins > sliders > seed, so the pass at a point runs the other way round: the seed's noise (shaped by
 * the sliders, which arrive as the profile), then the pins, then the strokes in the order drawn.
 *
 * Everything is a pointwise function of position: nothing reads a neighbouring sample or a view. That is what
 * lets a window refine the ground without moving what a coarser level drew.
 */
import { stage } from "@/mapwright/lib/hash";
import { nodeCeil, nodeFloor, stepOf } from "@/mapwright/lib/lattice";
import { fbm, fbmResidual, type FbmSpec } from "@/mapwright/lib/noise";
import { compileStrokes, type Course, type TerrainPoint } from "@/mapwright/lib/strokes";
import type { Rect, Seed, Stroke } from "@/mapwright/public/types";

/** What the sliders come to. Each generator has its own table from sliders to this. */
export interface TerrainProfile {
  /** lod of the coarsest octave. */
  top: number;
  /** lod of the finest octave: full detail. */
  bottom: number;
  /** Metres: the amplitude of the coarsest octave. */
  relief: number;
  /** Amplitude ratio from an octave to the next finer one, between 0 and 1. */
  gain: number;
  /** Metres added everywhere; above 0 is more land. */
  bias: number;
  /** Metres a water, sea or river stroke pushes the ground below 0. */
  waterDepth: number;
  /** Metres a high or range stroke adds. */
  rise: number;
  /** 0..1: more is more forest. */
  greenery: number;
}

/** Dry, buildable footing under a pin. Which pins ask for it is the generator's table. */
export interface GroundPin {
  x: number;
  y: number;
  radius: number;
}

export interface TerrainSpec {
  seed: Seed;
  profile: TerrainProfile;
  strokes: readonly Stroke[];
  pins: readonly GroundPin[];
}

export type Channel = keyof TerrainPoint;

export interface WindowRequest {
  rect: Rect;
  lod: number;
  /** Defaults to height alone. */
  channels?: readonly Channel[];
}

/** Node (column c, row r) is at ((ix0 + c) * step, (iy0 + r) * step). */
export interface TerrainWindow {
  lod: number;
  step: number;
  ix0: number;
  iy0: number;
  cols: number;
  rows: number;
  /** Row-major, cols * rows. */
  channels: Partial<Record<Channel, Float32Array<ArrayBuffer>>>;
}

export interface Terrain {
  /** Metres above the water level. */
  height(x: number, y: number, lod: number): number;
  at(x: number, y: number, lod: number): TerrainPoint;
  /** Every node from the rect, snapped outward. */
  window(request: WindowRequest): TerrainWindow;
  /** Metres: the most the height at this lod can differ from the height at full detail. */
  residual(lod: number): number;
  readonly courses: readonly Course[];
}

/** 2048 x 2048: more is a mistake in the lod, and would take the worker down with it. */
export const MAX_WINDOW_NODES = 4_194_304;

/** Stage names are part of what a stored recipe means: renaming one redraws every map. */
const HEIGHT = stage("terrain.height");
const COVER = stage("terrain.cover");

/** How wide, in noise units, the edge of a wood is between open ground and closed canopy. */
const COVER_EDGE = 0.15;

export function compileTerrain(spec: TerrainSpec): Terrain {
  const { seed, profile } = spec;
  const octaves: FbmSpec = { top: profile.top, bottom: profile.bottom, gain: profile.gain };
  const strokes = compileStrokes(spec.strokes, { waterDepth: profile.waterDepth, rise: profile.rise });
  const pins = spec.pins.filter((pin) => pin.radius > 0);
  const footing = 0.25 * profile.waterDepth;

  /** `wantCover` skips the second noise field where only the height is read, as a path search does. */
  function sample(x: number, y: number, lod: number, wantCover: boolean): TerrainPoint {
    const point: TerrainPoint = {
      height: profile.bias + profile.relief * fbm(seed, HEIGHT, x, y, octaves, lod),
      cover: 0,
      clear: 0,
      arid: 0,
      frozen: 0,
    };
    if (wantCover) {
      const lean = (2 * profile.greenery - 1) * 0.5;
      const wood = 0.5 + (fbm(seed, COVER, x, y, octaves, lod) + lean) / COVER_EDGE;
      point.cover = Math.max(0, Math.min(1, wood));
    }
    for (const pin of pins) {
      const dx = x - pin.x;
      const dy = y - pin.y;
      const t = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / pin.radius);
      const m = t * t * (3 - 2 * t);
      point.height += m * (Math.max(point.height, footing) - point.height);
    }
    strokes.apply(point, x, y);
    if (point.height < 0) point.cover = 0;
    return point;
  }

  function window({ rect, lod, channels = ["height"] }: WindowRequest): TerrainWindow {
    const ix0 = nodeFloor(rect.x0, lod);
    const iy0 = nodeFloor(rect.y0, lod);
    const cols = nodeCeil(rect.x1, lod) - ix0 + 1;
    const rows = nodeCeil(rect.y1, lod) - iy0 + 1;
    if (cols * rows > MAX_WINDOW_NODES) {
      throw new Error(`A ${cols} by ${rows} window is too large; ask for a coarser lod.`);
    }
    const step = stepOf(lod);
    const out: TerrainWindow["channels"] = {};
    const filled = channels.map((name) => ({ name, values: (out[name] = new Float32Array(cols * rows)) }));
    const wantCover = channels.includes("cover");
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const point = sample((ix0 + c) * step, (iy0 + r) * step, lod, wantCover);
        for (const { name, values } of filled) values[r * cols + c] = point[name];
      }
    }
    return { lod, step, ix0, iy0, cols, rows, channels: out };
  }

  return {
    height: (x, y, lod) => sample(x, y, lod, false).height,
    at: (x, y, lod) => sample(x, y, lod, true),
    window,
    residual: (lod) => profile.relief * fbmResidual(octaves, lod),
    courses: strokes.courses,
  };
}
