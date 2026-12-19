import { describe, expect, it } from "vitest";
import { angleOf, direction } from "@/mapwright/lib/trig";

/** Many turns either way, at steps that land in every octant. */
const ANGLES = Array.from({ length: 2001 }, (_, i) => (i - 1000) * 0.0173);

describe("deterministic trigonometry", () => {
  it("agrees with the engine's cosine and sine over many turns", () => {
    // Bug: a quadrant swapped or a sign lost, negative angles included, or a term missing from a series.
    for (const a of ANGLES) {
      const [x, y] = direction(a);
      expect(Math.abs(x - Math.cos(a))).toBeLessThan(1e-12);
      expect(Math.abs(y - Math.sin(a))).toBeLessThan(1e-12);
    }
  });

  it("agrees with the engine's atan2 all the way round", () => {
    // Bug: the wrong branch in one octant, or too few terms near 45 degrees.
    for (const a of ANGLES) {
      const x = 3 * Math.cos(a);
      const y = 3 * Math.sin(a);
      expect(Math.abs(angleOf(x, y) - Math.atan2(y, x))).toBeLessThan(1e-12);
    }
  });

  it.each([
    [0, 0, 0],
    [1, 0, 0],
    [-1, 0, Math.PI],
    [0, 1, Math.PI / 2],
    [0, -1, -Math.PI / 2],
  ])("gives the angle of (%f, %f) on the axes", (x, y, angle) => {
    // Bug: 0 / 0 at the origin, or the cut at the negative x axis on the wrong side.
    expect(angleOf(x, y)).toBe(angle);
  });
});
