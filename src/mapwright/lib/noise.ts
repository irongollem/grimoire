/*
 * Gradient noise and fBm for terrain (#1456). The guarantee: refining a window never moves what the coarser
 * level drew. Octave j has wavelength 2^j m and is exactly 0 on every multiple of it, so the octaves a level
 * leaves out (j <= lod) add nothing at that level's nodes.
 *
 * That rests on each octave's lattice sitting on the origin: no per-octave offset, rotation or domain warp
 * (each moves the zeros off the nodes), and no normalising by the amplitudes included, which would rescale the
 * coarse value as finer octaves arrive.
 */
import { hash32, type StageKey } from "@/mapwright/lib/hash";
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

/** No unit-gradient noise in 2D exceeds sqrt(2)/2; rounded up. */
const GNOISE_MAX = 0.7072;

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function corner(seed: Seed, st: StageKey, cx: number, cy: number, j: number, dx: number, dy: number): number {
  const g = GRAD[hash32(seed, st, cx, cy, j) & 7];
  return g[0] * dx + g[1] * dy;
}

/** 2D gradient noise of wavelength 2^j m at (x, y) metres. */
export function gnoise(seed: Seed, st: StageKey, x: number, y: number, j: number): number {
  const w = stepOf(j);
  const ix = Math.floor(x / w);
  const iy = Math.floor(y / w);
  const fx = x / w - ix;
  const fy = y / w - iy;
  const u = fade(fx);
  const n00 = corner(seed, st, ix, iy, j, fx, fy);
  const n10 = corner(seed, st, ix + 1, iy, j, fx - 1, fy);
  const n01 = corner(seed, st, ix, iy + 1, j, fx, fy - 1);
  const n11 = corner(seed, st, ix + 1, iy + 1, j, fx - 1, fy - 1);
  const north = n00 + u * (n10 - n00);
  const south = n01 + u * (n11 - n01);
  return north + fade(fy) * (south - north);
}

/** The octaves longer than 2^lod m, coarsest first. */
export function fbm(seed: Seed, st: StageKey, x: number, y: number, spec: FbmSpec, lod: number): number {
  let sum = 0;
  let amp = 1;
  for (let j = spec.top; j >= spec.bottom && j > lod; j--) {
    sum += amp * gnoise(seed, st, x, y, j);
    amp *= spec.gain;
  }
  return sum;
}

/** A bound on how far `fbm` at this lod can be from `fbm` with every octave. */
export function fbmResidual(spec: FbmSpec, lod: number): number {
  let omitted = 0;
  let amp = 1;
  for (let j = spec.top; j >= spec.bottom; j--) {
    if (j <= lod) omitted += amp;
    amp *= spec.gain;
  }
  return GNOISE_MAX * omitted;
}
