import { describe, expect, it } from "vitest";
import { dialsOf, NEUTRAL_DIALS } from "@/mapwright/lib/land/params";
import { rolledLand } from "@/mapwright/lib/land/landKit";

const NUMBERS = ["people", "ridge", "rain", "lakes", "woodShift", "realms", "contest"] as const;
const at = (v: number) => dialsOf(rolledLand({ settled: v, rugged: v, wet: v, wooded: v }));

describe("dialsOf", () => {
  // Bug: a factor written as a lerp ends a hair off 1 at the default, and every existing land rolls differently.
  it("is exactly neutral at the default recipe, number by number", () => {
    const dials = dialsOf(rolledLand());
    for (const key of NUMBERS) expect(Object.is(dials[key], NEUTRAL_DIALS[key]), key).toBe(true);
  });

  it("spans the documented range at 0 and at 1 (bug: a slider end does nothing, or empties the land)", () => {
    const low = at(0);
    const high = at(1);
    [low.people, low.ridge, low.rain, low.lakes, low.woodShift].forEach((got, i) => expect(got).toBeCloseTo([0.15, 0.2, 0.2, 0.1, -0.12][i], 10));
    expect([high.people, high.ridge, high.rain, high.lakes, high.woodShift]).toEqual([2, 1.8, 1.8, 1.9, 0.12]);
  });

  it("people rises with the settled slider on both sides of the default (bug: the two halves of the formula meet wrongly)", () => {
    const people = [0, 0.25, 0.5, 0.75, 1].map((v) => dialsOf(rolledLand({ settled: v })).people);
    expect(people).toEqual([...people].sort((a, b) => a - b));
    expect(new Set(people).size).toBe(5);
  });

  it("clamps the realm count to 1..5 (bug: realms 0 asks for no seats, 9 for more than the sheet holds)", () => {
    expect([0, 1, 3, 5, 9].map((realms) => dialsOf(rolledLand({ realms })).realms)).toEqual([1, 1, 3, 5, 5]);
  });
});
