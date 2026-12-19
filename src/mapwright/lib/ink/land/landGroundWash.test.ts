import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { landGroundWash } from "@/mapwright/lib/ink/land/landGroundWash";
import { moodSpec } from "@/mapwright/lib/ink/moods";
import { PAINT_SPECS } from "@/mapwright/lib/ink/paints";
import { makeSheet } from "@/mapwright/lib/ink/sheet";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";

describe("a realm's tint in a region window", () => {
  it("fades out where the base's nodes go under a lake, never stopping at a base cell's side", () => {
    // Bug: a lake is land to the window's wash but sea on the base grid, so the tint stopped dead at the last cell with
    // a land node: squares of the realm's colour inside the lake.
    const rect = { x0: 0, y0: 0, x1: 8192, y1: 4096 };
    const base = emptyGrid(rect, 11);
    for (let i = 0; i < base.height.length; i++) {
      const land = i % base.cols <= 1;
      base.height[i] = land ? 100 : -1;
      base.realm[i] = land ? 0 : -1;
    }
    const grid = emptyGrid(rect, 9);
    grid.height.fill(100);
    const size = { width: 800, height: 400 };
    const wash = landGroundWash({
      grid,
      base,
      realms: new Set([0]),
      zoning: "filled",
      sheet: makeSheet({ cx: 4096, cy: 2048, width: 8192 }, size, 7),
      paint: PAINT_SPECS.flat,
      mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.surveyor),
    });
    if (!wash) throw new Error("Flat paint lays a ground.");
    const row = Math.floor(wash.rows / 2);
    let sharpest = 0;
    for (let c = 1; c < wash.cols; c++) {
      for (let channel = 0; channel < 4; channel++) {
        const at = 4 * (row * wash.cols + c) + channel;
        sharpest = Math.max(sharpest, Math.abs(wash.rgba[at] - wash.rgba[at - 4]));
      }
    }
    expect(sharpest).toBeLessThan(6);
  });
});
