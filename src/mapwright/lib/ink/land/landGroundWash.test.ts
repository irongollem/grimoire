import { describe, expect, it } from "vitest";
import { HAND_SPECS } from "@/mapwright/lib/ink/hands";
import { ZONE_TONES, landGroundWash } from "@/mapwright/lib/ink/land/landGroundWash";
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
      realm: base.realm,
      edge: base.edge,
      tone: (id) => id,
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

describe("a realm's tint in another year", () => {
  it("follows that year's holders and their tones, never the base grid's", () => {
    // Bug: the wash reading today's realms from the grid, or a gone realm coloured by its id and not its tone.
    const rect = { x0: 0, y0: 0, x1: 8192, y1: 4096 };
    const base = emptyGrid(rect, 11);
    base.height.fill(100);
    const size = { width: 800, height: 400 };
    const middle = (realm: number, tone: number) => {
      const wash = landGroundWash({
        grid: base,
        base,
        realm: new Int8Array(base.height.length).fill(realm),
        edge: new Float32Array(base.height.length),
        tone: () => tone,
        realms: new Set([0]),
        zoning: "filled",
        sheet: makeSheet({ cx: 4096, cy: 2048, width: 8192 }, size, 7),
        paint: PAINT_SPECS.flat,
        mood: moodSpec(DEFAULT_MOOD, HAND_SPECS.surveyor),
      });
      const at = 4 * ((wash?.rows ?? 0) / 2) * (wash?.cols ?? 0) + 2 * (wash?.cols ?? 0);
      return [...(wash?.rgba.slice(at, at + 3) ?? [])];
    };
    // Nobody's ground on a grid whose own realms are empty: the given holder alone tints it.
    const none = middle(-1, 0);
    const red = middle(0, 0);
    const slate = middle(0, 5);
    expect(red).not.toEqual(none);
    expect(slate[2] - slate[0]).toBeGreaterThan(red[2] - red[0] + 10);
  });
});

describe("the realms' tones", () => {
  it("gives five realms and a gone one each its own tone, the first five as they were", () => {
    // Bug: a gone realm sharing a living one's colour, or a new tone moving a realm already drawn.
    expect(ZONE_TONES).toHaveLength(6);
    expect(new Set(ZONE_TONES.map((tone) => tone.join(","))).size).toBe(6);
    expect(ZONE_TONES.slice(0, 5)).toEqual([
      [188, 92, 80],
      [196, 150, 56],
      [78, 136, 140],
      [140, 108, 150],
      [118, 140, 88],
    ]);
  });
});
