/*
 * The one place metres become sheet units (#1456). Line weights are in units and only lean on the scale
 * between two fixed ends, so a hamlet and a city both read as drawn with the same pens.
 */
import { vertexJitter } from "@/mapwright/lib/ink/inkNoise";
import type { Sheet, Weight } from "@/mapwright/lib/ink/types";
import { smoothstep } from "@/mapwright/lib/town/params";
import type { Point, Seed, View } from "@/mapwright/public/types";

/** Units per metre at which the sheet counts as city scale (closeness 0) and hamlet scale (1). */
const FAR_K = 0.7;
const NEAR_K = 3.8;

/** Hair, fine, medium, heavy: units at closeness 0 and 1. */
const WEIGHTS: Record<Weight, readonly [min: number, max: number]> = {
  0: [0.45, 0.7],
  1: [0.7, 1.1],
  2: [1.15, 1.9],
  3: [1.9, 3],
};

/** `view` gives the centre and width in metres; the height follows the sheet's own shape. */
export function makeSheet(view: View, size: { width: number; height: number }, seed: Seed): Sheet {
  const { width, height } = size;
  const k = width / view.width;
  const closeness = smoothstep(FAR_K, NEAR_K, k);
  const x = (metres: number) => (metres - view.cx) * k + width / 2;
  const y = (metres: number) => (metres - view.cy) * k + height / 2;
  const halfWidth = view.width / 2;
  const halfHeight = height / (2 * k);

  return {
    width,
    height,
    view,
    k,
    closeness,
    seed,
    x,
    y,
    len: (metres) => metres * k,
    weight: (weight) => {
      const [min, max] = WEIGHTS[weight];
      return min + (max - min) * closeness;
    },
    ring: (points: readonly Point[], wobble) => {
      const out = new Float32Array(points.length * 2);
      points.forEach(([mx, my], i) => {
        const [jx, jy] = vertexJitter(seed, mx, my);
        out[2 * i] = x(mx) + jx * wobble;
        out[2 * i + 1] = y(my) + jy * wobble;
      });
      return out;
    },
    visible: (mx, my, margin) =>
      Math.abs(mx - view.cx) <= halfWidth + margin && Math.abs(my - view.cy) <= halfHeight + margin,
  };
}
