import { describe, expect, it } from "vitest";
import { LAND_RING, ringFrom, TOWN_RING } from "@/mapwright/lib/lock/lockRing";
import { isLandHold } from "@/mapwright/public/landRecipe";
import type { Point } from "@/mapwright/public/types";

const square = (side: number): Point[] => [
  [0.26, 0.26],
  [side + 0.26, 0.26],
  [side + 0.26, side + 0.26],
  [0.26, side + 0.26],
];

/** A circle drawn with 120 teeth: more corners than a hold may have, fewer than a town's lock may. */
const scribble = (radius: number, tooth: number): Point[] =>
  Array.from({ length: 120 }, (_, i) => {
    // A rational circle: no trigonometry, so the same points on every machine.
    const t = (i / 120) * 4;
    const u = (t % 1) * 2 - 1;
    const d = 1 + u * u;
    const [x, y] = [(2 * u) / d, (1 - u * u) / d];
    const r = radius + (i % 2 ? tooth : 0);
    const turned: Point[] = [
      [x, y],
      [y, -x],
      [-x, -y],
      [-y, x],
    ];
    const [px, py] = turned[Math.floor(t)];
    return [px * r, py * r];
  });

describe("ringFrom", () => {
  it("fits a town's ring to tenths of a metre unless told otherwise", () => {
    // Bug: the town's numbers lost when the rule became an argument, or the land's becoming the default.
    expect(ringFrom(square(100))).toEqual(ringFrom(square(100), TOWN_RING));
    expect(ringFrom(square(100))?.[0]).toEqual([0.3, 0.3]);
    expect(ringFrom(square(19))).toBeNull();
  });

  it("fits a land's ring to whole metres and refuses one under 25 square kilometres", () => {
    // Bug: a slip of the finger on a land held as a stretch of border.
    expect(ringFrom(square(4_900), LAND_RING)).toBeNull();
    expect(ringFrom(square(5_100), LAND_RING)?.[0]).toEqual([0, 0]);
  });

  it("cuts a land's ring to the corners a hold may have", () => {
    // Bug: a ring with the town's 200 corners, which the recipe's parser then drops.
    const ring = ringFrom(scribble(60_000, 3_000), LAND_RING)!;
    expect(ring.length).toBeGreaterThan(6);
    expect(isLandHold({ id: "h", ring })).toBe(true);
  });
});
