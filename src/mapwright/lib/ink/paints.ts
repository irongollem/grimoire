/*
 * The three paints (#1456). A paint changes colour only: no ink, letter or furniture reads this, so the
 * linework is the same under all three.
 */
import type { Paint } from "@/mapwright/public/ink";

export interface PaintSpec {
  id: Paint;
  /** Whether the ground wash image is painted. */
  ground: boolean;
  /** "knockout": only the paper fills that hide what is under roads, squares and roofs. */
  fills: "colour" | "knockout";
  /** Colour wander of the ground, two octaves: broad, then fine. */
  variance: readonly [number, number];
  alphaNoise: number;
  /** Count of water blooms on the ground. */
  blooms: number;
  granulation: boolean;
  /** Pigment pooled inside a wash's edge; width in units. */
  rim: { width: number; alpha: number } | null;
  /** Units a wash sits off its linework. */
  register: number;
  /** Least and most. */
  roofAlpha: readonly [number, number];
  /** River colour running into the banks: strokes `width` times the river's width. */
  bleed: readonly { width: number; alpha: number }[];
}

export const PAINT_SPECS: Record<Paint, PaintSpec> = {
  watercolour: {
    id: "watercolour",
    ground: true,
    fills: "colour",
    variance: [36, 15],
    alphaNoise: 0.3,
    blooms: 22,
    granulation: true,
    rim: { width: 2.2, alpha: 0.22 },
    register: 1.1,
    roofAlpha: [0.5, 0.85],
    bleed: [
      { width: 2.6, alpha: 0.07 },
      { width: 1.7, alpha: 0.1 },
    ],
  },
  flat: {
    id: "flat",
    ground: true,
    fills: "colour",
    variance: [0, 0],
    alphaNoise: 0,
    blooms: 0,
    granulation: false,
    rim: null,
    register: 0,
    roofAlpha: [1, 1],
    bleed: [],
  },
  ink: {
    id: "ink",
    ground: false,
    fills: "knockout",
    variance: [0, 0],
    alphaNoise: 0,
    blooms: 0,
    granulation: false,
    rim: null,
    register: 0,
    roofAlpha: [0, 0],
    bleed: [],
  },
};
