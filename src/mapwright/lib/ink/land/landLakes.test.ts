import { describe, expect, it } from "vitest";
import { lakesAsLand, outOfLakes } from "@/mapwright/lib/ink/land/landLakes";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import type { LandLake } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const square = (x: number, y: number, side: number): Point[] => [[x, y], [x + side, y], [x + side, y + side], [x, y + side]];
const lake: LandLake = { id: "lake-0-0", ring: square(0, 0, 8192), islands: [], level: 100, outflow: null, terminal: true, nodes: 16 };

describe("ground below the datum inside a lake", () => {
  it("draws no coast of the sea under the lake's water, and keeps the sea's own", () => {
    // Bug: the deep floor of a lake outlined as a coast, so shores showed inside the water.
    const inside = square(2048, 2048, 2048);
    const outside = square(20_000, 0, 2048);
    expect(outOfLakes([inside, outside], [lake])).toEqual([outside]);
  });

  it("is washed as land under the lake, so no sea colour shows through", () => {
    // Bug: patches of the sea's blue inside a lake, where its floor lies under the datum.
    const grid = emptyGrid({ x0: 0, y0: 0, x1: 20_480, y1: 8192 }, 11);
    grid.height.fill(-5);
    const washed = lakesAsLand(grid, [lake]);
    const at = (x: number, y: number) => washed.height[(y / 2048) * grid.cols + x / 2048];
    expect(at(4096, 4096)).toBeGreaterThan(0);
    expect(at(16_384, 4096)).toBeLessThan(0);
    expect(grid.height.every((h) => h < 0)).toBe(true);
  });
});
