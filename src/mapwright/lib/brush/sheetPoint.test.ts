import { describe, expect, it } from "vitest";
import { metresAt, sheetViewBox } from "@/mapwright/lib/brush/sheetPoint";

// A 1600 m view on an 800 x 565.5 px canvas at (100, 50): half a CSS pixel per metre.
const view = { cx: 200, cy: -100, width: 1600 };
const rect = { left: 100, top: 50, width: 800, height: 565.5 };

describe("metresAt", () => {
  it("scales by the CSS width and measures from both centres", () => {
    // Bug: forgetting the canvas's left/top, the view's centre, or using height for the scale.
    expect(metresAt(view, rect, 500, 332.75)).toEqual([200, -100]);
    expect(metresAt(view, rect, 100, 50)).toEqual([-600, -665.5]);
  });
});

describe("sheetViewBox", () => {
  it("is centred on the view with the sheet's shape", () => {
    // Bug: a square box, or a box starting at the centre. The sheet is 1600 x 1131.
    expect(sheetViewBox(view)).toBe("-600 -665.5 1600 1131");
  });
});
