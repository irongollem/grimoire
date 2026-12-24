// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPlaceholderTile } from "./placeholderTile";

afterEach(() => vi.restoreAllMocks());

describe("bound placeholders (#1465)", () => {
  // Rows of the 128 px tile, from the design's table: the strip stands on the line at y 64.
  it.each([
    ["boundFence", 48, 32],
    ["boundHedge", 32, 64],
    ["boundCliff", 48, 64],
    ["boundPier", 56, 40],
  ] as const)("paints %s as a band from row %i, %i rows deep", (category, top, height) => {
    const rects: number[][] = [];
    const ctx = { clearRect: () => {}, fillRect: (...args: number[]) => rects.push(args), fillText: () => {} };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    getPlaceholderTile({ pack_id: "p", category, variant: 0 });
    expect(rects).toEqual([[0, top, 128, height]]);
  });
});
