/*
 * The few colours of the sheet (#1456). Any other tone is a named `mix` of these with paper or ink, so the
 * hands and paints stay one family.
 */
import type { Hand } from "@/mapwright/public/ink";
import type { Pigment, Rgb } from "@/mapwright/lib/ink/types";

export const PAPER: Record<Hand, Rgb> = {
  surveyor: [242, 236, 224],
  quill: [239, 230, 211],
  monk: [239, 230, 211],
};

export const INK: Record<Hand, Rgb> = {
  surveyor: [43, 32, 25],
  quill: [52, 36, 24],
  monk: [52, 36, 24],
};

/** "paper" is not here: it is the hand's own, `HandSpec.paperRgb`. */
export const PIGMENTS: Record<Exclude<Pigment, "paper">, Rgb> = {
  water: [173, 200, 198],
  green: [160, 170, 108],
  roof: [190, 132, 84],
  earth: [216, 190, 150],
  straw: [204, 194, 132],
  stone: [214, 201, 174],
  rubric: [138, 43, 34],
  shadow: [43, 32, 25],
  russet: [176, 104, 52],
  blossom: [248, 218, 228],
  snow: [236, 240, 246],
};

export const WATER_INK: Rgb = [44, 70, 80];
export const GREEN_INK: Rgb = [58, 62, 34];

/** `a` at 0, `b` at 1. */
export function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  const f = Math.max(0, Math.min(1, amount));
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}
