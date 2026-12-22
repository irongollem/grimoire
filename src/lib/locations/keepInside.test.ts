import { describe, expect, it } from "vitest";
import { keepInside } from "./keepInside";

const bounds = { x: 12, y: 56, width: 366, height: 400 };
const half = { width: 55, height: 14 };

describe("keepInside", () => {
  // Bug: a chip at the right edge cut off, because it was centred on a midpoint with no care for the free rect.
  it("leaves a label that already fits where it is", () => {
    expect(keepInside({ x: 200, y: 200 }, half, bounds)).toEqual({ x: 0, y: 0 });
  });

  it.each([
    ["right", { x: 370, y: 200 }, { x: 378 - 55 - 370, y: 0 }],
    ["left", { x: 20, y: 200 }, { x: 12 + 55 - 20, y: 0 }],
    ["bottom", { x: 200, y: 450 }, { x: 0, y: 456 - 14 - 450 }],
    ["top", { x: 200, y: 60 }, { x: 0, y: 56 + 14 - 60 }],
  ])("brings a label past the %s edge back to it, touching it", (_side, centre, moved) => {
    expect(keepInside(centre, half, bounds)).toEqual(moved);
  });

  // Bug: a label wider than the room pinned to one edge, so the other half is cut instead of both a little.
  it("centres a label wider than the free rect", () => {
    expect(keepInside({ x: 300, y: 200 }, { width: 200, height: 14 }, bounds).x).toBe(12 + 183 - 300);
  });
});
