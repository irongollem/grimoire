import { describe, expect, it, vi } from "vitest";
import { coastOf } from "@/mapwright/lib/land/coast";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landGround } from "@/mapwright/lib/land/ground";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { BASE_LOD, LAND_GRID_RECT, SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
import { breakStraights } from "@/mapwright/lib/land/straight";
import { LAND_SHEET, type LandGrid } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** Seeds whose coast ran ruler-straight along the rim's clamp (120 to 380 km on the first six, 76 to 240 on the rest). */
const SEEDS = [1, 2, 4, 5, 9, 12, 17, 42];
/** What the sliders come to at their ends. */
const ENDS = [
  { landmass: 0.1, broken: 0.1 },
  { landmass: 0.9, broken: 0.9 },
  { landmass: 0.9, broken: 0.1 },
  { landmass: 0.1, broken: 0.9 },
];
const MID = { landmass: 0.5, broken: 0.5 };

/** Each land's base grid is made once: the sheet's frame, the outline and the straight coast all read the same ones. */
const bases = new Map<string, LandGrid>();
function baseOf(seed: number, sliders: { landmass: number; broken: number }): LandGrid {
  const key = `${seed}:${sliders.landmass}:${sliders.broken}`;
  let grid = bases.get(key);
  if (!grid) {
    grid = groundOf(landGround(rolledLand({ seed, ...sliders })), LAND_GRID_RECT, BASE_LOD);
    bases.set(key, grid);
  }
  return grid;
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
  it("keeps six per cent of the sheet's width and height in sea on every side, at every seed", () => {
    // Bug: a coast that runs off the sheet, or a continent that fills it to a ruled edge, because the fade to sea reached land at the rim.
    for (const seed of SEEDS) expect(seaMargin(baseOf(seed, MID)), `seed ${seed}`).toBeGreaterThanOrEqual(0.06);
  });

  it("keeps the same sea at the slider's ends, where the land is pushed hardest against the rim", () => {
    // Bug: the margin held at the middle of the sliders and lost at their ends, where a wide land meets the rim.
    for (const sliders of ENDS) {
      for (const seed of [3, 42]) {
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
      const coast = coastOf(baseOf(seed, MID));
      const ring = coast.reduce((best, line) => (length(line) > length(best) ? line : best), coast[0]);
      expect(length(ring) / hullLength(ring), `seed ${seed}`).toBeGreaterThan(1.15);
    }
  });
});

/** Metres a coast may stray from a straight line and still be called ruled. */
const RULED = 3000;
/** The longest run of a coast that stays within RULED of the chord across it, in metres (the coast's points, in order). */
function longestRuled(line: readonly Point[]): number {
  const strays = (from: number, to: number): boolean => {
    const dx = line[to][0] - line[from][0];
    const dy = line[to][1] - line[from][1];
    const chord = Math.sqrt(dx * dx + dy * dy);
    for (let i = from + 1; i < to; i++) {
      if (Math.abs((line[i][0] - line[from][0]) * dy - (line[i][1] - line[from][1]) * dx) > RULED * chord) return true;
    }
    return false;
  };
  let best = 0;
  let to = 1;
  for (let from = 0; from < line.length - 1; from++) {
    to = Math.max(to, from + 1);
    while (to + 1 < line.length && !strays(from, to + 1)) to++;
    const dx = line[to][0] - line[from][0];
    const dy = line[to][1] - line[from][1];
    best = Math.max(best, Math.sqrt(dx * dx + dy * dy));
  }
  return best;
}

describe("the coast", () => {
  it("is ruler-straight nowhere: no stretch within 3 km of a straight line for more than 34 km, even where the land meets the rim", () => {
    // Bug: the rim's clamp cutting the land off along a line, so a coast ran 76 to 380 km dead straight, and 41 to 64 km
    // stretches the noise alone left ruled.
    for (const seed of SEEDS) {
      const base = baseOf(seed, MID);
      const grid = { ...base, height: base.height.slice(), ridge: base.ridge.slice(), warmth: base.warmth.slice(), wetness: base.wetness.slice(), biome: base.biome.slice(), cover: base.cover.slice(), shore: base.shore.slice(), edge: base.edge.slice() };
      breakStraights(grid, seed);
      const worst = Math.max(...coastOf(grid).map(longestRuled));
      expect(worst / 1000, `seed ${seed}`).toBeLessThan(34);
    }
  });

  it("can tell a ruled line from a wandering one", () => {
    // Bug: a measure that calls every coast wandering (or none), so the test above could never fail.
    const ruled: Point[] = Array.from({ length: 60 }, (_, i) => [i * 2000, 0]);
    expect(longestRuled(ruled) / 1000).toBeCloseTo(118, 0);
    const bays: Point[] = Array.from({ length: 60 }, (_, i) => [i * 2000, i % 4 < 2 ? 0 : 9000]);
    expect(longestRuled(bays) / 1000).toBeLessThan(15);
  });
});
