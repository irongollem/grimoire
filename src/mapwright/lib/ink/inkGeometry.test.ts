import { describe, expect, it } from "vitest";
import { insideAny, insideRings } from "@/mapwright/lib/ink/inkGeometry";
import type { Point } from "@/mapwright/public/types";

describe("insideAny", () => {
  // Bug: an edge listed in one band only, so a tall shore is missed; or two bodies' rings counted together.
  it("answers as insideRings does, across many bands, with an island and two overlapping bodies", () => {
    const lake: Point[][] = [[[0, 0], [200, 10], [180, 190], [-10, 150]], [[60, 60], [120, 70], [90, 130]]];
    const other: Point[][] = [[[150, 100], [300, 100], [300, 260], [150, 260]]];
    const inside = insideAny([lake, other]);
    const wrong: string[] = [];
    for (let x = -40; x <= 340; x += 7) {
      for (let y = -40; y <= 300; y += 7) {
        if (inside([x, y]) !== (insideRings(lake, [x, y]) || insideRings(other, [x, y]))) wrong.push(`${x},${y}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(inside([10, 100])).toBe(true);
    expect(inside([90, 90])).toBe(false);
  });
});
