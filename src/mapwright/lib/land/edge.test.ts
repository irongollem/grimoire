import { describe, expect, it } from "vitest";
import { coastOf } from "@/mapwright/lib/land/coast";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landGround } from "@/mapwright/lib/land/ground";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { BASE_LOD, LAND_GRID_RECT, SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
import { LAND_SHEET, type LandGrid } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
/** What the sliders come to at their ends and in the middle. */
const SLIDERS = [
  { landmass: 0.5, broken: 0.5 },
  { landmass: 0.1, broken: 0.1 },
  { landmass: 0.9, broken: 0.9 },
  { landmass: 0.9, broken: 0.1 },
  { landmass: 0.1, broken: 0.9 },
];

function baseOf(seed: number, sliders: { landmass: number; broken: number }): LandGrid {
  return groundOf(landGround(rolledLand({ seed, ...sliders })), LAND_GRID_RECT, BASE_LOD);
}

/** The share of the sheet's width or height between the nearest land and the sheet's edge, the least of the four. */
function seaMargin(grid: LandGrid): number {
  let least = 1;
  for (let i = 0; i < grid.height.length; i++) {
    if (grid.height[i] <= 0) continue;
    const x = (grid.ix0 + (i % grid.cols)) * grid.step;
    const y = (grid.iy0 + (i - (i % grid.cols)) / grid.cols) * grid.step;
    least = Math.min(least, 0.5 - Math.abs(x / SHEET_W), 0.5 - Math.abs(y / SHEET_H));
  }
  return least;
}

function length(line: Point[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += Math.sqrt((line[i][0] - line[i - 1][0]) ** 2 + (line[i][1] - line[i - 1][1]) ** 2);
  return total;
}

/** Andrew's monotone chain. */
function hullLength(points: Point[]): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = (list: Point[]): Point[] => {
    const chain: Point[] = [];
    for (const p of list) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  const ring = [...build(sorted), ...build([...sorted].reverse())];
  return length([...ring, ring[0]]);
}

describe("the sheet's frame", () => {
  it("keeps six per cent of the sheet's width and height in sea on every side, at every seed and at the slider's ends", () => {
    // Bug: a coast that runs off the sheet, or a continent that fills it to a ruled edge, because the fade to sea reached land at the rim.
    for (const sliders of SLIDERS) {
      for (const seed of SEEDS) {
        expect(seaMargin(baseOf(seed, sliders)), `seed ${seed} at ${JSON.stringify(sliders)}`).toBeGreaterThanOrEqual(0.06);
      }
    }
  });

  it("lets a land stroke reach the sheet's very edge: the brush outranks the outline", () => {
    // Bug: the outline mask applied after the strokes, so a DM cannot paint land to the edge of the sheet.
    const ground = landGround(
      rolledLand({ seed: 7, strokes: [{ id: "edge", kind: "land", paths: [[[LAND_SHEET.x1 - 2000, 0]]], radius: 20_000 }] }),
    );
    expect(ground.sample(LAND_SHEET.x1 - 2000, 0, 11).height).toBeGreaterThan(0);
    expect(landGround(rolledLand({ seed: 7 })).sample(LAND_SHEET.x1 - 2000, 0, 11).height).toBeLessThanOrEqual(0);
  });
});

describe("the outline", () => {
  it("is a coast that wanders: well over a convex blob's length round its biggest landmass, at every seed", () => {
    // Bug: a land masked by a plain rectangle or ellipse, whose coast is as long as its hull's.
    for (const seed of SEEDS) {
      const coast = coastOf(baseOf(seed, SLIDERS[0]));
      const ring = coast.reduce((best, line) => (length(line) > length(best) ? line : best), coast[0]);
      expect(length(ring) / hullLength(ring), `seed ${seed}`).toBeGreaterThan(1.15);
    }
  });
});
