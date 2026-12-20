import { describe, expect, it } from "vitest";
import { canvasMeasure, fitLabel } from "./annotationFit";

/** A face half as wide as it is high, so a label of n letters is n * px / 2 wide. A 128px square takes 120. */
const measure = (text: string, px: number) => (text.length * px) / 2;
const letters = (n: number) => "m".repeat(n);

describe("fitLabel", () => {
  it.each([
    // 11 letters at the usual 20.48px are 112.6 wide: no reason to shrink.
    [11, 20.48],
    // 15 letters need 16px to be 120 wide.
    [15, 16],
    // 17 need 14.1px, still over the smallest (14.08).
    [17, 240 / 17],
    [18, null],
  ])("letters %i letters at %s px (bug: cut by letter count, squeezed instead of shrunk, or shrunk past reading)", (n, px) => {
    const size = fitLabel(measure, letters(n), 128);
    if (px === null) expect(size).toBeNull();
    else expect(size).toBeCloseTo(px, 6);
  });
});

describe("canvasMeasure", () => {
  it("leaves the canvas's font as it was (bug: measuring a label changes what is drawn next)", () => {
    const ctx = { font: "10px serif", measureText: () => ({ width: 1 }) };
    canvasMeasure(ctx)("Mill", 20);
    expect(ctx.font).toBe("10px serif");
  });
});
