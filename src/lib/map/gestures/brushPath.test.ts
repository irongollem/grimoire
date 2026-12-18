import { describe, expect, it } from "vitest";
import { BRUSH_FIT_PAUSE_MS, brushSteps } from "./brushPath";

describe("brushSteps", () => {
  it("never leaves more than a third of a radius between discs, and ends on the pointer", () => {
    const from: [number, number] = [1, 1];
    const to: [number, number] = [9, 7];
    const r = 1.5;
    const steps = brushSteps(from, to, r);
    let prev = from;
    for (const p of steps) {
      expect(Math.hypot(p[0] - prev[0], p[1] - prev[1])).toBeLessThanOrEqual(r / 3 + 1e-9);
      prev = p;
    }
    expect(steps[steps.length - 1]).toEqual(to);
    expect(steps.length).toBe(Math.ceil(10 / (r / 3)));
  });

  it("a stroke's first point is just that point", () => {
    expect(brushSteps(null, [4, 5], 2)).toEqual([[4, 5]]);
  });

  it("a pointer that has not moved adds one disc, not a run", () => {
    expect(brushSteps([3, 3], [3, 3], 2)).toEqual([[3, 3]]);
  });

  it("keeps the fit pause the dungeon brush has always had", () => {
    expect(BRUSH_FIT_PAUSE_MS).toBe(150);
  });
});
