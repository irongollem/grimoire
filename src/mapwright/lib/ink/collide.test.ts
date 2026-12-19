import { describe, expect, it } from "vitest";
import { GRID_CELL, boxGrid } from "@/mapwright/lib/ink/collide";

describe("the box grid", () => {
  it("finds a box that reaches across cells, once, and no box that only shares a cell", () => {
    // Bug: a long box filed under its first cell alone, or counted once per cell.
    const grid = boxGrid<string>();
    grid.add({ x0: -GRID_CELL, y0: 0, x1: 4 * GRID_CELL, y1: 4 }, "long");
    grid.add({ x0: 3 * GRID_CELL, y0: 20, x1: 3 * GRID_CELL + 4, y1: 24 }, "below");
    expect(grid.hits({ x0: GRID_CELL, y0: 0, x1: 4 * GRID_CELL, y1: 8 })).toEqual(["long"]);
  });
});
