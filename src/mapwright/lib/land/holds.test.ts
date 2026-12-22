import { describe, expect, it } from "vitest";
import { pairKey } from "@/mapwright/lib/land/cells";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { catchesBorder, heldBy } from "@/mapwright/lib/land/holds";
import type { Point } from "@/mapwright/public/types";

const LOD = 11;
const STEP = 2048;
const COLS = 40;
const ROWS = 40;
const grid = emptyGrid({ x0: 0, y0: 0, x1: (COLS - 1) * STEP, y1: (ROWS - 1) * STEP }, LOD);
const cell = new Int16Array(COLS * ROWS).fill(-1);
// Two realms part between columns 9 and 10, the sea lies from column 30 on; a cell north and south in each realm.
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < 30; c++) {
    const i = r * COLS + c;
    grid.realm[i] = c < 10 ? 0 : 1;
    cell[i] = (c < 10 ? 0 : 1) + (r < 20 ? 0 : 2);
  }
}
const LINE = 9.5 * STEP;

function box(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);

describe("what a held ring holds", () => {
  it("catches both cells of the border inside the ring, and no others", () => {
    // Bug: one side of a held stretch left free to be taken, or the whole border held by a ring round part of it.
    const held = heldBy(grid, cell, [box(LINE - 2000, 4 * STEP, LINE + 2000, 8 * STEP)]);
    expect(sorted(held.cells)).toEqual([0, 1]);
    expect(sorted(held.pairs)).toEqual([pairKey(0, 1)]);
  });

  it("holds a border well inside a wide ring, whose own edge is far from it", () => {
    // Bug: only the ring's edge read, so a generous ring round a stretch holds nothing.
    const held = heldBy(grid, cell, [box(LINE - 12_000, -20_000, LINE + 12_000, ROWS * STEP + 20_000)]);
    expect(sorted(held.cells)).toEqual([0, 1, 2, 3]);
  });

  it("catches a border just beside the ring, and none further than the slop", () => {
    // Bug: a ring drawn round the warped line on screen missing the lattice line under it, or catching far ones.
    const beside = (gap: number) => box(LINE + gap, 4 * STEP, LINE + gap + 8000, 8 * STEP);
    expect(sorted(heldBy(grid, cell, [beside(2000)]).cells)).toEqual([0, 1]);
    expect(heldBy(grid, cell, [beside(4500)]).cells.size).toBe(0);
  });

  it("catches nothing over the sea or along the shore", () => {
    // Bug: the coast counted as a border, so a ring on the shore is taken for a held stretch.
    expect(catchesBorder(grid, box(32 * STEP, 4 * STEP, 36 * STEP, 8 * STEP))).toBe(false);
    expect(catchesBorder(grid, box(28 * STEP, 4 * STEP, 31 * STEP, 8 * STEP))).toBe(false);
    expect(heldBy(grid, cell, [box(28 * STEP, 4 * STEP, 31 * STEP, 8 * STEP)]).pairs.size).toBe(0);
    expect(catchesBorder(grid, box(LINE - 2000, 4 * STEP, LINE + 2000, 8 * STEP))).toBe(true);
  });

  it("adds up the rings, each on its own", () => {
    // Bug: only the first hold read.
    const north = box(LINE - 2000, 4 * STEP, LINE + 2000, 8 * STEP);
    const south = box(LINE - 2000, 28 * STEP, LINE + 2000, 32 * STEP);
    expect(sorted(heldBy(grid, cell, [north, south]).pairs)).toEqual([pairKey(0, 1), pairKey(2, 3)]);
  });

  it("does not walk a ring whose box is nowhere near a border", () => {
    // Bug: every ring tested corner by corner against every border segment of the land.
    let reads = 0;
    const far = new Proxy(box(70 * STEP, 0, 74 * STEP, 4 * STEP), {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    expect(catchesBorder(grid, far)).toBe(false);
    expect(reads).toBeLessThan(20);
  });
});
