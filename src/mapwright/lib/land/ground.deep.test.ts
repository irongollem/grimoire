import { describe, expect, it, vi } from "vitest";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landGround } from "@/mapwright/lib/land/ground";
import { findNode, landMasses, landShare, rolledLand } from "@/mapwright/lib/land/landKit";
import { BASE_LOD, LAND_GRID_RECT } from "@/mapwright/lib/land/params";
import { BIOMES, LAND_CLIMATES, LAND_SHEET, type LandGrid, type LandRecipe } from "@/mapwright/public/land";
import type { LandStrokeKind } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** The base grid of a recipe, made once. */
const bases = new Map<string, LandGrid>();
function baseOf(recipe: LandRecipe): LandGrid {
  const key = JSON.stringify(recipe);
  let grid = bases.get(key);
  if (!grid) {
    grid = groundOf(landGround(recipe), LAND_GRID_RECT, BASE_LOD);
    bases.set(key, grid);
  }
  return grid;
}

const SEEDS = [3, 7, 11, 19];
/** Two lands are enough for a slider's trend, and each recipe costs a whole grid. */
const TREND = [7, 11];
const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

describe("the two sliders", () => {
  it("land more of the sheet the more landmass there is, and read as the canvas's frames at the ends", () => {
    // Bug: the landmass slider ignored, wired backwards, or so flat that 0.1 and 0.9 draw the same map.
    const shares = [0.1, 0.3, 0.5, 0.7, 0.9].map((landmass) =>
      mean(TREND.map((seed) => landShare(baseOf(rolledLand({ seed, landmass }))))),
    );
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThan(shares[i - 1] + 0.04);
    // 0.5 is one big land with a few islands: about 35 to 50 per cent; 0.1 mostly sea; 0.9 most of the sheet inside its sea margin.
    expect(shares[2]).toBeGreaterThan(0.33);
    expect(shares[2]).toBeLessThan(0.52);
    expect(shares[0]).toBeLessThan(0.15);
    expect(shares[4]).toBeGreaterThan(0.5);
  });

  it("breaks the land into more pieces the more it is broken, from one continent to an archipelago", () => {
    // Bug: the broken slider ignored, so every land is the same shape of continent.
    const pieces = [0, 0.25, 0.5, 0.75, 1].map((broken) =>
      TREND.reduce((sum, seed) => sum + landMasses(baseOf(rolledLand({ seed, broken }))), 0),
    );
    // A ragged shore sheds a few islets whatever the setting, so the trend is judged over the slider's thirds.
    expect(pieces[2]).toBeGreaterThan(pieces[0]);
    expect(pieces[4]).toBeGreaterThan(pieces[2]);
    expect(pieces[4]).toBeGreaterThan(1.6 * pieces[0]);
    // And an unbroken one has one landmass bigger than all the others together.
    const one = baseOf(rolledLand({ seed: 7, broken: 0 }));
    expect(landMasses(one, 400)).toBe(1);
  });

  it("keeps the share of land to the landmass slider when the land is broken", () => {
    // Bug: breaking the land up also drowns it, so the two sliders cannot be set apart.
    const share = (broken: number): number => mean(SEEDS.map((seed) => landShare(baseOf(rolledLand({ seed, broken })))));
    expect(Math.abs(share(1) - share(0))).toBeLessThan(0.1);
  });

  it("fades the seed's land to sea before the sheet's edge, so no coast runs off it", () => {
    // Bug: land on the outermost ring of the sheet, which a coastline would run off.
    for (const landmass of [0.5, 1]) {
      for (const seed of [3, 7, 11]) {
        const grid = baseOf(rolledLand({ seed, landmass, broken: 0.2 }));
        for (let r = 0; r < grid.rows; r++) {
          for (let c = 0; c < grid.cols; c++) {
            const x = (grid.ix0 + c) * grid.step;
            const y = (grid.iy0 + r) * grid.step;
            const nearEdge = x < LAND_SHEET.x0 * 0.97 || x > LAND_SHEET.x1 * 0.97 || y < LAND_SHEET.y0 * 0.97 || y > LAND_SHEET.y1 * 0.97;
            if (nearEdge) expect(grid.height[r * grid.cols + c]).toBeLessThanOrEqual(0);
          }
        }
      }
    }
  });
});

describe("the climate", () => {
  const rows = (grid: LandGrid): { top: Set<string>; bottom: Set<string>; all: Set<string> } => {
    const top = new Set<string>();
    const bottom = new Set<string>();
    const all = new Set<string>();
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const i = r * grid.cols + c;
        if (grid.height[i] <= 0) continue;
        const y = (grid.iy0 + r) * grid.step;
        const name = BIOMES[grid.biome[i]];
        all.add(name);
        if (y < LAND_SHEET.y0 * 0.5) top.add(name);
        if (y > LAND_SHEET.y1 * 0.5) bottom.add(name);
      }
    }
    return { top, bottom, all };
  };
  const world = (preset: keyof typeof LAND_CLIMATES): ReturnType<typeof rows> => {
    const sets = SEEDS.map((seed) => rows(baseOf(rolledLand({ seed, climate: LAND_CLIMATES[preset] }))));
    const union = (pick: (s: ReturnType<typeof rows>) => Set<string>): Set<string> => new Set(sets.flatMap((s) => [...pick(s)]));
    return { top: union((s) => s.top), bottom: union((s) => s.bottom), all: union((s) => s.all) };
  };

  it("puts ice and tundra over most of the top of a cold north and none of the hot biomes", () => {
    // Bug: the north's warmth ignored, so a cold climate grows what a hot one does.
    const cold = world("coldNorth");
    expect(cold.top.has("ice") || cold.top.has("tundra")).toBe(true);
    for (const hot of ["sand", "savanna", "jungle"]) expect(cold.top.has(hot)).toBe(false);
    const frozen = (preset: keyof typeof LAND_CLIMATES): number => {
      let cool = 0;
      let land = 0;
      for (const seed of SEEDS) {
        const grid = baseOf(rolledLand({ seed, climate: LAND_CLIMATES[preset] }));
        for (let r = 0; r < grid.rows; r++) {
          if ((grid.iy0 + r) * grid.step > LAND_SHEET.y0 * 0.5) continue;
          for (let c = 0; c < grid.cols; c++) {
            const i = r * grid.cols + c;
            if (grid.height[i] <= 0) continue;
            land++;
            if (grid.biome[i] <= BIOME_INDEX.tundra) cool++;
          }
        }
      }
      return cool / land;
    };
    expect(frozen("coldNorth")).toBeGreaterThan(0.5);
    expect(frozen("temperate")).toBeLessThan(0.2);
  });

  it("gives the coldest preset a visible ice and tundra north, and the hottest a dry south, as shares of the land", () => {
    // Bug: a climate that the sea margin leaves out (latitude read over the whole sheet while the land sits inside it), so no ice or sand shows.
    const share = (preset: keyof typeof LAND_CLIMATES, names: string[]): number => {
      let hit = 0;
      let land = 0;
      for (const seed of SEEDS) {
        const grid = baseOf(rolledLand({ seed, climate: LAND_CLIMATES[preset] }));
        for (let i = 0; i < grid.height.length; i++) {
          if (grid.height[i] <= 0) continue;
          land++;
          if (names.includes(BIOMES[grid.biome[i]])) hit++;
        }
      }
      return hit / land;
    };
    expect(share("coldNorth", ["ice", "tundra"])).toBeGreaterThan(0.08);
    expect(share("coldNorth", ["ice"])).toBeGreaterThan(0.04);
    expect(share("hotSouth", ["sand", "savanna", "steppe"])).toBeGreaterThan(0.15);
    // And the bands are in order from the pole: ice, then tundra, then taiga, then the temperate ground.
    const meanRow = (name: string): number => {
      let sum = 0;
      let n = 0;
      for (const seed of SEEDS) {
        const grid = baseOf(rolledLand({ seed, climate: LAND_CLIMATES.coldNorth }));
        for (let i = 0; i < grid.height.length; i++) {
          if (grid.height[i] <= 0 || BIOMES[grid.biome[i]] !== name) continue;
          sum += Math.floor(i / grid.cols);
          n++;
        }
      }
      return sum / n;
    };
    expect(meanRow("ice")).toBeLessThan(meanRow("tundra"));
    expect(meanRow("tundra")).toBeLessThan(meanRow("taiga"));
    expect(meanRow("taiga")).toBeLessThan(meanRow("grass"));
  });

  it("puts sand, savanna and jungle at the bottom of a hot south and no ice", () => {
    // Bug: the south's warmth ignored.
    const hot = world("hotSouth");
    for (const biome of ["sand", "savanna", "jungle"]) expect(hot.bottom.has(biome)).toBe(true);
    // A snow cap on a high peak is right in any climate; ice on the plains of the south is not.
    expect(hot.bottom.has("ice")).toBe(false);
  });

  it("has both ends of the world in the whole-world preset, and every biome across the four presets", () => {
    // Bug: a biome that no climate can reach, or a preset that is only one of the others.
    const whole = world("wholeWorld");
    expect(whole.top.has("ice")).toBe(true);
    expect(whole.bottom.has("jungle") || whole.bottom.has("sand") || whole.bottom.has("savanna")).toBe(true);
    const everything = new Set<string>();
    for (const preset of Object.keys(LAND_CLIMATES) as (keyof typeof LAND_CLIMATES)[]) for (const b of world(preset).all) everything.add(b);
    expect([...everything].sort()).toEqual([...BIOMES].sort());
  });

  it("gives a wood by the climate: firs in the cold, jungle in the hot, broadleaf between", () => {
    // Bug: one kind of wood on every ground.
    const kinds = (preset: keyof typeof LAND_CLIMATES): Set<number> => {
      const grid = baseOf(rolledLand({ seed: 7, climate: LAND_CLIMATES[preset] }));
      return new Set(grid.cover.filter((cover, i) => cover > 0 && grid.height[i] > 0));
    };
    expect(kinds("coldNorth").has(2)).toBe(true);
    expect(kinds("hotSouth").has(3)).toBe(true);
    expect(kinds("temperate").has(1)).toBe(true);
    expect(kinds("coldNorth").has(3)).toBe(false);
  });
});

describe("the brush outranks the seed", () => {
  const recipe = rolledLand({ seed: 7 });
  const grid = baseOf(recipe);
  const inland = findNode(grid, (i) => grid.height[i] > 0 && grid.edge[i] >= 6 && grid.ridge[i] === 0 && grid.biome[i] !== BIOME_INDEX.sand && grid.cover[i] === 0);
  const offshore = findNode(grid, (i) => grid.height[i] <= 0 && grid.shore[i] >= 6);
  const dab = (kind: LandStrokeKind, at: [number, number]): LandRecipe =>
    rolledLand({ seed: 7, strokes: [{ id: "s", kind, paths: [[at]], radius: 30_000 }] });
  const sampleAt = (r: LandRecipe, at: [number, number]) => landGround(r).sample(at[0], at[1], BASE_LOD);

  it("turns land to water under a sea stroke and water to land under a land stroke", () => {
    // Bug: the brush read before the seed, or the sea and land strokes swapped.
    expect(sampleAt(recipe, inland).height).toBeGreaterThan(0);
    expect(sampleAt(dab("sea", inland), inland).height).toBeLessThan(0);
    expect(sampleAt(recipe, offshore).height).toBeLessThanOrEqual(0);
    expect(sampleAt(dab("land", offshore), offshore).height).toBeGreaterThan(0);
  });

  it("lifts ridge and height under a range stroke, and nothing off it", () => {
    // Bug: a range stroke that raises the height but leaves the ridge channel at the seed's, so no mountain is drawn.
    const before = sampleAt(recipe, inland);
    const after = sampleAt(dab("range", inland), inland);
    expect(before.ridge).toBe(0);
    expect(after.ridge).toBeGreaterThan(0.8);
    expect(after.height).toBeGreaterThan(before.height + 1500);
    const far: [number, number] = [inland[0] + 150_000, inland[1]];
    expect(sampleAt(dab("range", inland), far).ridge).toBe(sampleAt(recipe, far).ridge);
  });

  it("makes sand of a desert stroke, ice of an ice stroke and a wood of a forest stroke", () => {
    // Bug: arid and frozen not carried from the terrain point into the biome, or cover not into the wood.
    expect(sampleAt(dab("desert", inland), inland).biome).toBe(BIOME_INDEX.sand);
    expect(sampleAt(dab("ice", inland), inland).biome).toBe(BIOME_INDEX.ice);
    expect(sampleAt(recipe, inland).cover).toBe(0);
    expect(sampleAt(dab("forest", inland), inland).cover).toBeGreaterThan(0);
  });

  it("drowns a mountain's ridge under a sea stroke", () => {
    // Bug: a ridge left standing on a cell that is water.
    const peak = findNode(grid, (i) => grid.ridge[i] > 0.9);
    const drowned = sampleAt(dab("sea", peak), peak);
    expect(drowned.height).toBeLessThan(0);
    expect(drowned.ridge).toBe(0);
  });
});

describe("a window refines the grid and never moves it", () => {
  it.each([
    ["no brush", rolledLand({ seed: 7 })],
    [
      "the brush",
      rolledLand({
        seed: 5,
        strokes: [
          { id: "a", kind: "range", paths: [[[0, 0], [60_000, 20_000]]], radius: 15_000 },
          { id: "b", kind: "desert", paths: [[[-40_000, 10_000]]], radius: 30_000 },
          { id: "c", kind: "sea", paths: [[[30_000, 40_000]]], radius: 12_000 },
        ],
      }),
    ],
  ])("agrees with the base grid on every coarse node (%s)", (_name, recipe) => {
    // Bug: a domain warp or per-octave fold, or a channel computed from a neighbour, so a finer window moves what the
    // coarse grid drew.
    const base = baseOf(recipe);
    const rect = { x0: -50_000, y0: -30_000, x1: 70_000, y1: 50_000 };
    const fine = groundOf(landGround(recipe), rect, 9);
    expect(fine.step).toBe(512);
    let compared = 0;
    for (let r = 0; r < base.rows; r++) {
      for (let c = 0; c < base.cols; c++) {
        const gx = base.ix0 + c;
        const gy = base.iy0 + r;
        const fc = gx * 4 - fine.ix0;
        const fr = gy * 4 - fine.iy0;
        if (fc < 0 || fr < 0 || fc >= fine.cols || fr >= fine.rows) continue;
        const b = r * base.cols + c;
        const f = fr * fine.cols + fc;
        expect([fine.height[f], fine.ridge[f], fine.warmth[f], fine.wetness[f], fine.biome[f], fine.cover[f]]).toEqual([
          base.height[b],
          base.ridge[b],
          base.warmth[b],
          base.wetness[b],
          base.biome[b],
          base.cover[b],
        ]);
        compared++;
      }
    }
    // Bug: a window that misses the grid, which would pass for nothing.
    expect(compared).toBeGreaterThan(300);
  });

  it("adds detail between the coarse nodes: the finer octaves are there where the coarse grid only interpolates", () => {
    // Bug: a window that only repeats the coarse values, so zooming in shows a blurred grid.
    const recipe = rolledLand({ seed: 7 });
    const ground = landGround(recipe);
    const fine = groundOf(ground, { x0: -20_000, y0: -20_000, x1: 20_000, y1: 20_000 }, 6);
    let differs = 0;
    let total = 0;
    for (let r = 0; r < fine.rows; r++) {
      for (let c = 0; c < fine.cols; c++) {
        const x = (fine.ix0 + c) * fine.step;
        const y = (fine.iy0 + r) * fine.step;
        if (x % 2048 === 0 && y % 2048 === 0) continue;
        total++;
        if (Math.abs(fine.height[r * fine.cols + c] - ground.sample(x, y, BASE_LOD).height) > 0.5) differs++;
      }
    }
    expect(differs / total).toBeGreaterThan(0.5);
  });
});

describe("determinism", () => {
  it("makes the same ground from the same recipe and another from another seed", () => {
    // Bug: state kept between runs (the proposal's stash leaking), or a seed that is not read.
    const a = groundOf(landGround(rolledLand({ seed: 7 })), LAND_GRID_RECT, BASE_LOD);
    const b = groundOf(landGround(rolledLand({ seed: 7 })), LAND_GRID_RECT, BASE_LOD);
    const c = groundOf(landGround(rolledLand({ seed: 8 })), LAND_GRID_RECT, BASE_LOD);
    expect(b.height).toEqual(a.height);
    expect(b.ridge).toEqual(a.ridge);
    expect(b.wetness).toEqual(a.wetness);
    expect(b.biome).toEqual(a.biome);
    expect(c.height).not.toEqual(a.height);
  });

  it("answers a point the same whichever point was asked before", () => {
    // Bug: a value read from the proposal's stash that belongs to the last point asked, not this one.
    const ground = landGround(rolledLand({ seed: 7 }));
    const first = ground.sample(10_000, 20_000, BASE_LOD);
    ground.sample(-200_000, -100_000, BASE_LOD);
    expect(ground.sample(10_000, 20_000, BASE_LOD)).toEqual(first);
  });

  it("fills the realm with -1 and the edge with the cells in from the sea, until realms are laid", () => {
    // Bug: a realm channel with garbage in it, or a shore that is not zero on land.
    const grid = baseOf(rolledLand({ seed: 7 }));
    expect(grid.realm.every((value) => value === -1)).toBe(true);
    for (let i = 0; i < grid.height.length; i++) {
      if (grid.height[i] > 0) {
        expect(grid.shore[i]).toBe(0);
        expect(grid.edge[i]).toBeGreaterThanOrEqual(1);
      } else {
        expect(grid.edge[i]).toBe(0);
        expect(grid.shore[i]).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
