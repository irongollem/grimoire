/*
 * Noise and fBm for terrain (#1456), built like midpoint displacement. The guarantee: refining a window never
 * moves what the coarser level drew. Octave j lives on a lattice 2^j m apart. It gives the nodes new at that
 * level a value of their own and adds exactly nothing on the coarser level's nodes (every second one), so a
 * level-k node is finished once octave k has been added. The top octave has no coarser level and is random on
 * every node: it is the ground everything else displaces.
 *
 * That rests on each octave's lattice sitting on the origin: no per-octave offset, rotation or domain warp
 * (each moves the zeros off the nodes), and no normalising by the amplitudes included, which would rescale the
 * coarse value as finer octaves arrive.
 */
import { hashColumn, hashTail, type StageKey } from "@/mapwright/lib/hash";
import { stepOf } from "@/mapwright/lib/lattice";
import type { Seed } from "@/mapwright/public/types";

/** Octaves run from wavelength 2^top m down to 2^bottom m; each finer one has `gain` times the amplitude. */
export interface FbmSpec {
  top: number;
  bottom: number;
  gain: number;
}

const D = 0.7071067811865476;

/** Literals, because Math.cos and Math.sin may differ between engines. */
const GRAD: readonly (readonly [number, number])[] = [
  [1, 0],
  [D, D],
  [0, 1],
  [-D, D],
  [-1, 0],
  [-D, -D],
  [0, -1],
  [D, -D],
];

/** How far a node's own value reaches either way, beside the slope through it. */
const VALUE = 0.5;
/** VALUE, plus sqrt(2)/2 which no unit-gradient noise in 2D exceeds, rounded up. */
const OCTAVE_MAX = 1.2072;

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** What one lattice node contributes at (dx, dy) cells from it: its value and the slope through it. */
function corner(column: number, cx: number, cy: number, j: number, dx: number, dy: number, top: boolean) {
  const h = hashTail(column, cy, j);
  const g = GRAD[h & 7];
  // Even both ways is a node of the level above, which must keep the value it already has.
  const coarser = !top && (cx & 1) === 0 && (cy & 1) === 0;
  const value = coarser ? 0 : VALUE * ((h >>> 8) / 8388608 - 1);
  return value + g[0] * dx + g[1] * dy;
}

/** One octave of wavelength 2^j m at (x, y) metres. `top` marks the coarsest octave of a sum. */
export function octave(seed: Seed, st: StageKey, x: number, y: number, j: number, top = false): number {
  const w = stepOf(j);
  const ix = Math.floor(x / w);
  const iy = Math.floor(y / w);
  const fx = x / w - ix;
  const fy = y / w - iy;
  const u = fade(fx);
  const west = hashColumn(seed, st, ix);
  const east = hashColumn(seed, st, ix + 1);
  const n00 = corner(west, ix, iy, j, fx, fy, top);
  const n10 = corner(east, ix + 1, iy, j, fx - 1, fy, top);
  const n01 = corner(west, ix, iy + 1, j, fx, fy - 1, top);
  const n11 = corner(east, ix + 1, iy + 1, j, fx - 1, fy - 1, top);
  const north = n00 + u * (n10 - n00);
  const south = n01 + u * (n11 - n01);
  return north + fade(fy) * (south - north);
}

/** The top octave and every finer one down to wavelength 2^lod m, coarsest first. */
export function fbm(seed: Seed, st: StageKey, x: number, y: number, spec: FbmSpec, lod: number): number {
  let sum = 0;
  let amp = 1;
  for (let j = spec.top; j >= spec.bottom && (j >= lod || j === spec.top); j--) {
    sum += amp * octave(seed, st, x, y, j, j === spec.top);
    amp *= spec.gain;
  }
  return sum;
}

/** A bound on how far `fbm` at this lod can be from `fbm` with every octave. */
export function fbmResidual(spec: FbmSpec, lod: number): number {
  let omitted = 0;
  let amp = 1;
  for (let j = spec.top; j >= spec.bottom; j--) {
    if (j < lod && j < spec.top) omitted += amp;
    amp *= spec.gain;
  }
  return OCTAVE_MAX * omitted;
}
