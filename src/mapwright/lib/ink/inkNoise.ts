/*
 * The renderer's randomness (#1456): every value is keyed by a position in metres or by a stroke's own key,
 * never by a counter, so a redraw, a pan or a grown town leaves what was already drawn as it was.
 */
import { hash32, rand01, stage, type StageKey } from "@/mapwright/lib/hash";
import { quantise } from "@/mapwright/lib/town/params";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import type { Seed } from "@/mapwright/public/types";

export { valueNoise2 };

const KEY = stage("ink.key");
const VERTEX = stage("ink.vertex");

/** A `PenStroke.key` or `WashStroke.key` from where the thing is; `extra` tells apart strokes at one spot. */
export function keyAt(mx: number, my: number, extra = 0): number {
  return hash32(0, KEY, quantise(mx), quantise(my), extra);
}

/** How a vertex at this spot is nudged: x and y, each -1..1. */
export function vertexJitter(seed: Seed, mx: number, my: number): [x: number, y: number] {
  const qx = quantise(mx);
  const qy = quantise(my);
  return [rand01(seed, VERTEX, qx, qy, 0) * 2 - 1, rand01(seed, VERTEX, qx, qy, 1) * 2 - 1];
}

/** -1..1, smooth along `s` (distance over wavelength), its own run for each integer `key`. */
export function noise1(seed: Seed, st: StageKey, key: number, s: number): number {
  return valueNoise2(seed, st, s, key) * 2 - 1;
}
