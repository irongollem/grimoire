import { describe, expect, it } from "vitest";
import { cragsOf, type CragGround } from "@/mapwright/lib/town/crags";

const STEP = 8;
const HALF = 30;

/** A square of ground, `height` in metres at (x, y). */
function ground(height: (x: number, y: number) => number): CragGround {
  const cols = 2 * HALF + 1;
  const values = Array.from({ length: cols * cols }, (_, i) => height((i % cols - HALF) * STEP, (Math.floor(i / cols) - HALF) * STEP));
  return { cols, rows: cols, step: STEP, ix0: -HALF, iy0: -HALF, height: values };
}

/** 80 m of drop to the south over 80 m: a slope of 1 between y = 0 and y = 80. */
const drop = (_: number, y: number) => 80 - Math.max(0, Math.min(80, y));
const never = () => false;

describe("cragsOf", () => {
  it("draws one crest along the top of a drop, high ground on the left, and none along its foot", () => {
    // Bugs: both edges of the steep patch drawn; the face painted uphill.
    const crags = cragsOf(ground(drop), never);
    expect(crags).toHaveLength(1);
    const { points } = crags[0];
    for (const [, y] of points) expect(y).toBeLessThan(30);
    // Right of travel is (-dy, dx): south, downhill, means travelling east.
    expect(points[points.length - 1][0]).toBeGreaterThan(points[0][0]);
  });

  it("turns the crest round when the ground falls the other way", () => {
    const [{ points }] = cragsOf(ground((x, y) => drop(x, -y)), never);
    expect(points[points.length - 1][0]).toBeLessThan(points[0][0]);
  });

  it("leaves a gentle slope alone", () => {
    expect(cragsOf(ground((x, y) => drop(x, y) * 0.35), never)).toEqual([]);
  });

  it("drops a face too short to read, and one beside water", () => {
    // Bug: a knoll 40 m across speckles the sheet; a river bank is taken for a cliff.
    expect(cragsOf(ground((x, y) => (Math.abs(x) < 20 ? drop(x, y) : 0)), never)).toEqual([]);
    expect(cragsOf(ground(drop), (_, y) => y < 40)).toEqual([]);
  });
});
