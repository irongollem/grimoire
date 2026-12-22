import { describe, expect, it } from "vitest";
import { scarIndex } from "@/mapwright/lib/ink/harmScars";
import { rand01, stage } from "@/mapwright/lib/hash";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import { MAX_RECIPE_STROKE_POINTS, MAX_STROKE_RADIUS } from "@/mapwright/public/strokeLimits";
import type { Point, Scar } from "@/mapwright/public/types";

const S = stage("test.scars");

/** `strokes` scars of `points` each, scattered over `spread` metres. */
function scattered(strokes: number, points: number, spread: number, radius: (k: number) => number): Scar[] {
  return Array.from({ length: strokes }, (_, k) => ({
    id: `s${k}`,
    kind: "flooded",
    radius: radius(k),
    paths: [Array.from({ length: points }, (_, j): Point => [(rand01(1, S, k, j, 0) - 0.5) * spread, (rand01(1, S, k, j, 1) - 0.5) * spread])],
  }));
}

const inside = (radius: number, d: number) => radius - d;
const places = Array.from({ length: 400 }, (_, i): Point => [(rand01(2, S, i, 0) - 0.5) * 3000, (rand01(2, S, i, 1) - 0.5) * 3000]);

describe("the nearest paint", () => {
  it("scores what checking every segment would, over dabs, lines and several radii", () => {
    // Bug: a branch dropped that held the best piece, or pieces lost in the sort or the cutting up of long segments.
    const scars = [...scattered(30, 5, 2000, (k) => 20 + 9 * k), ...scattered(8, 1, 2000, () => 60)];
    const index = scarIndex(scars);
    for (const [x, y] of places) {
      let brute = -100;
      for (const { radius, paths } of scars) {
        const [path] = paths;
        for (let i = 0; i < Math.max(1, path.length - 1); i++) brute = Math.max(brute, radius - nearestOnSegment(path[i], path[i + 1] ?? path[i], x, y).distance);
      }
      expect(index.best(x, y, inside, -100, Infinity)).toBeCloseTo(brute, 6);
    }
  });

  it.each([
    ["ten long scrawls", 10, 500],
    ["many short ones", 500, 40],
  ])("asks little of the most a recipe may hold: %s", (_, strokes, points) => {
    // Bug: every segment walked for every sample, which took a draw seconds for one stored map.
    expect(strokes * points).toBeLessThanOrEqual(MAX_RECIPE_STROKE_POINTS);
    const index = scarIndex(scattered(strokes, points, 2000, () => MAX_STROKE_RADIUS));
    let asked = 0;
    for (const [x, y] of places) {
      index.best(
        x / 2,
        y / 2,
        (radius, d) => {
          asked++;
          return d <= radius ? 1 - d / radius : -1;
        },
        -1e-9,
        0.9,
        0.02,
      );
    }
    expect(asked / places.length).toBeLessThan(200);
  });
});
