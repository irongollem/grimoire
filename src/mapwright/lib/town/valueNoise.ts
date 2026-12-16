/*
 * Smooth value noise for the town generator's wobbles (#1456): a random value on every whole number, eased
 * between them. Keyed by position (lib/hash.ts), so it can be asked anywhere in any order.
 */
import { rand01, type StageKey } from "@/mapwright/lib/hash";
import type { Seed } from "@/mapwright/public/types";

/** Smoothstep: flat at both ends, so no crease shows along a lattice line. */
function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 0..1; x and y are in noise units (metres over the wavelength). */
export function valueNoise2(seed: Seed, st: StageKey, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = ease(x - ix);
  const fy = ease(y - iy);
  const top = rand01(seed, st, ix, iy) * (1 - fx) + rand01(seed, st, ix + 1, iy) * fx;
  const bottom = rand01(seed, st, ix, iy + 1) * (1 - fx) + rand01(seed, st, ix + 1, iy + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

/** -1..1 along a line: the row halfway between two lattice rows. */
export function valueNoise1(seed: Seed, st: StageKey, s: number): number {
  return valueNoise2(seed, st, s, 0.5) * 2 - 1;
}
