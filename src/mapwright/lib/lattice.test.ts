import { describe, expect, it } from "vitest";
import { lodForStep, lodForView, nodeRound, snapRect, stepOf, viewRect } from "@/mapwright/lib/lattice";

describe("the lod ladder", () => {
  it.each([
    [-4, 0.0625],
    [0, 1],
    [1, 2],
    [11, 2048],
    [22, 4194304],
  ])("lod %i samples every %f metres", (lod, metres) => {
    // Bug: a ladder that is not exact powers of two, so levels stop nesting.
    expect(stepOf(lod)).toBe(metres);
  });

  it("puts every node of a level on the finer level too", () => {
    // Bug: a cell-centred lattice, whose coarse samples no fine window ever hits.
    for (const i of [-5, -1, 0, 3]) {
      expect(nodeRound(i * stepOf(4), 3) * stepOf(3)).toBe(i * stepOf(4));
    }
  });

  it.each([
    [1024, 10],
    [1023.999, 9],
    [1025, 10],
    [1, 0],
    [0.9, -1],
    [0.25, -2],
  ])("a step of at most %f metres is lod %i", (metres, lod) => {
    // Bug: rounding up, which would sample coarser than asked.
    expect(lodForStep(metres)).toBe(lod);
  });

  it("picks the lod from the width a view is drawn at", () => {
    // Bug: pixels and metres swapped.
    expect(lodForView({ cx: 0, cy: 0, width: 4096 }, 1024)).toBe(2);
  });

  it("covers a view's rect about its centre", () => {
    // Bug: the aspect applied the wrong way round.
    expect(viewRect({ cx: 10, cy: -10, width: 8 }, 2)).toEqual({ x0: 6, y0: -12, x1: 14, y1: -8 });
  });

  it("only ever grows a rect when snapping, on both sides of the origin", () => {
    // Bug: truncation toward zero, which shrinks negative edges.
    expect(snapRect({ x0: -5, y0: -0.5, x1: 5, y1: 4 }, 2)).toEqual({ x0: -8, y0: -4, x1: 8, y1: 4 });
  });
});
