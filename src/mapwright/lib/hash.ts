/*
 * Position-keyed randomness (#1456 decision 7): a value is a function of (seed, stage, x, y, extra) and of
 * nothing drawn before it, so changing one input never reshuffles the rest. Stage names are part of what a
 * stored recipe means: renaming one redraws every map.
 */
import type { Seed } from "@/mapwright/public/types";

export type StageKey = number & { readonly __stage: unique symbol };

/** FNV-1a over the name. Call once at module scope, never per sample. */
export function stage(name: string): StageKey {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return (h >>> 0) as StageKey;
}

/** murmur3's finaliser. */
function mix(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** A uint32. x, y and extra are integers (lattice indices); never pass a coordinate in metres. */
export function hash32(seed: Seed, st: StageKey, x: number, y: number, extra = 0): number {
  // Mixed after each input: XOR-ing unmixed coordinates makes (x, y) and (y, x) collide.
  return hashTail(hashColumn(seed, st, x), y, extra);
}

/** The first half of `hash32`, for callers that ask many y of one x. */
export function hashColumn(seed: Seed, st: StageKey, x: number): number {
  return mix(mix((seed ^ st) | 0) ^ Math.imul(x | 0, 0x9e3779b1));
}

/** The rest of `hash32`, from a `hashColumn`. */
export function hashTail(column: number, y: number, extra: number): number {
  return mix(mix(column ^ Math.imul(y | 0, 0x85ebca77)) ^ Math.imul(extra | 0, 0xc2b2ae3d)) >>> 0;
}

/** [0, 1). */
export function rand01(seed: Seed, st: StageKey, x: number, y: number, extra = 0): number {
  return hash32(seed, st, x, y, extra) / 4294967296;
}

/** [lo, hi). */
export function randRange(seed: Seed, st: StageKey, x: number, y: number, lo: number, hi: number, extra = 0): number {
  return lo + rand01(seed, st, x, y, extra) * (hi - lo);
}

/** 0 to n - 1. */
export function randInt(seed: Seed, st: StageKey, x: number, y: number, n: number, extra = 0): number {
  return Math.floor(rand01(seed, st, x, y, extra) * n);
}
