import { describe, expect, it, vi } from "vitest";
import { breach } from "@/mapwright/lib/land/breach";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { generateLand } from "@/mapwright/lib/land/generate";
import { inLake, lakesOf, LAKE_HUGE, ringHas } from "@/mapwright/lib/land/lakes";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { chainsOf, drain, riversOf } from "@/mapwright/lib/land/rivers";
import { oceanOf } from "@/mapwright/lib/land/sites";
import type { LandGrid } from "@/mapwright/public/land";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** A lod-11 grid (a node every 2,048 m), all grass and wet, the height whatever `height` says of (c, r). */
function made(cols: number, rows: number, height: (c: number, r: number) => number): LandGrid {
  const grid = emptyGrid({ x0: 0, y0: 0, x1: (cols - 1) * 2048, y1: (rows - 1) * 2048 }, 11);
  grid.wetness.fill(1);
  grid.warmth.fill(0.5);
  grid.biome.fill(3);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grid.height[r * cols + c] = height(c, r);
  return grid;
}

/** The sea down the west edge, a plain that rises eastwards, and `bowl` cut into it. */
const plain = (c: number, r: number, bowl: (c: number, r: number) => number | null): number => (c === 0 ? -5 : (bowl(c, r) ?? 100 + c));

/** The most a stream climbs between its nodes, over the water-free part of every chain. */
function worstClimb(grid: LandGrid): number {
  const drainage = drain(grid, 1);
  let worst = 0;
  for (const chain of chainsOf(grid, drainage)) {
    let low = Infinity;
    for (const cell of chain.cells) {
      if (drainage.sea[cell] || drainage.basins.of[cell] >= 0) continue;
      low = Math.min(low, grid.height[cell]);
      worst = Math.max(worst, grid.height[cell] - low);
    }
  }
  return worst;
}

describe("the lakes of a drainage", () => {
  /** A valley down row 10 to the sea, with a pit in its floor, `wide` by `tall` nodes and `floor` metres up. */
  const pitted = (wide: number, tall: number, floor: number): LandGrid =>
    made(60, 40, (c, r) => plain(c, r, (cc, rr) => (cc >= 30 && cc < 30 + wide && rr >= 10 && rr < 10 + tall ? floor : 100 + 2 * cc + 4 * Math.abs(rr - 10))));

  it("cut through a bowl that is too small or too shallow: no lake, and the ground itself drains to the sea", () => {
    // Bug: a land's every dip made a lake, a district of them where the frame draws a few.
    for (const [wide, tall, floor] of [[3, 3, 20], [8, 4, 120]]) {
      const grid = pitted(wide, tall, floor);
      const drainage = breach(grid, 1);
      expect(drainage.basins.list, `${wide} by ${tall}`).toEqual([]);
      const lowest = Math.max(...drainage.depth);
      expect(lowest, `${wide} by ${tall}`).toBeLessThan(0.5);
      expect(riversOf(grid, drainage, 1).some((river) => river.sea && river.points.some(([x]) => x > 33 * 2048))).toBe(true);
    }
  });

  it("make a lake of a deep broad bowl, and the stream ends in it instead of climbing out", () => {
    // Bug: a deep bowl cut through as a small one is, the river dipping 100 m into it and climbing out again.
    const grid = pitted(5, 4, 20);
    const drainage = breach(grid, 1);
    expect(drainage.basins.list).toHaveLength(1);
    expect(drainage.basins.list[0].cells).toHaveLength(20);
    expect(worstClimb(grid)).toBeLessThan(10);
    const into = riversOf(grid, drainage, 1).filter((river) => river.lake === drainage.basins.list[0].id);
    expect(into.length).toBeGreaterThan(0);
    for (const river of into) expect(river.sea).toBe(false);
  });

  it("keep a hill in a lake as an island: its ground is not water", () => {
    // Bug: only the outer shore kept, so the hill was painted over and read as water.
    const grid = made(60, 40, (c, r) =>
      plain(c, r, (cc, rr) => {
        if (cc === 14 && rr === 12) return 500;
        if (cc >= 11 && cc <= 17 && rr >= 9 && rr <= 15) return 20;
        if (cc >= 10 && cc <= 18 && rr >= 8 && rr <= 16) return cc === 18 && rr === 12 ? 90 : 300;
        return null;
      }),
    );
    const [lake] = lakesOf(grid, drain(grid, 1).basins, 1);
    expect(lake.islands).toHaveLength(1);
    expect(inLake([lake], 14 * 2048, 12 * 2048)).toBe(false);
    expect(inLake([lake], 12 * 2048, 12 * 2048)).toBe(true);
  });

  it("fill a bowl to its spill and let the river out where it spills: the surface is the pass, the river starts on the shore", () => {
    // Bug: a river leaving a lake from somewhere other than its spill (or from inside the water), or a lake drawn below its pass.
    const grid = made(40, 24, (c, r) =>
      plain(c, r, (cc, rr) => {
        if (rr >= 8 && rr <= 11 && cc >= 8 && cc <= 12) return 20;
        if (rr >= 7 && rr <= 12 && cc >= 7 && cc <= 13) return cc === 13 && rr === 10 ? 60 : 300;
        return null;
      }),
    );
    const drainage = drain(grid, 1);
    const [lake] = lakesOf(grid, drainage.basins, 1);
    expect(drainage.basins.list).toHaveLength(1);
    expect(lake.terminal).toBe(false);
    // The pass the water spills over is the plain beside the notch, 114 m, and the bowl's 20 nodes and the notch lie under it.
    expect(lake.level).toBeGreaterThan(113);
    expect(lake.level).toBeLessThan(116);
    expect(lake.nodes).toBe(21);
    expect(lake.outflow).not.toBeNull();
    const out = lake.outflow ?? [0, 0];
    expect(Math.abs(out[0] - 14 * 2048)).toBeLessThan(2048);
    expect(Math.abs(out[1] - 10 * 2048)).toBeLessThan(2048);
    expect(ringHas(lake.ring, 10 * 2048, 10 * 2048)).toBe(true);
    expect(ringHas(lake.ring, 20 * 2048, 10 * 2048)).toBe(false);
    const leaving = riversOf(grid, drainage, 1).filter((river) => river.from === lake.id);
    expect(leaving.length).toBeGreaterThan(0);
    expect(leaving[0].points[0]).toEqual(lake.outflow);
    expect(leaving[0].sea || leaving[0].joins !== undefined || leaving[0].lake !== undefined).toBe(true);
  });

  it("hold a bowl too big for one lake as a terminal lake of its lowest nodes, with the rest of the bowl draining into it", () => {
    // Bug: a bowl of 2,500 nodes filled to its spill as one 10,000 km2 lake, or its dry slopes left draining uphill over the rim.
    const grid = made(90, 60, (c, r) =>
      plain(c, r, (cc, rr) => {
        if (rr >= 8 && rr <= 32 && cc >= 8 && cc <= 32) return 20 + 4 * Math.abs(cc - 20) + 4 * Math.abs(rr - 20);
        if (rr >= 7 && rr <= 33 && cc >= 7 && cc <= 33) return cc === 33 && rr === 20 ? 90 : 400;
        return null;
      }),
    );
    const drainage = drain(grid, 1);
    const [lake] = lakesOf(grid, drainage.basins, 1);
    expect(lake.terminal).toBe(true);
    expect(lake.nodes * 2048 * 2048).toBeLessThanOrEqual(LAKE_HUGE);
    expect(lake.nodes * 2048 * 2048).toBeGreaterThan(0.4 * LAKE_HUGE);
    expect(lake.outflow).toBeNull();
    // Water from the high side of the bowl runs down into the lake, not out over the rim.
    const high = 10 * 90 + 10;
    let at = high;
    for (let steps = 0; steps < 200 && drainage.basins.of[at] < 0; steps++) at = drainage.down[at];
    expect(drainage.basins.of[at]).toBe(0);
    expect(worstClimb(grid)).toBeLessThan(10);
    expect(riversOf(grid, drainage, 1).some((river) => river.from === lake.id)).toBe(false);
  });
});

describe("the lakes of a land", () => {
  const seeds = [1, 7, 42, 100];

  it("are listed biggest first, each its own, and the same every time", () => {
    // Bug: a lake keyed by its place in a list, so rerolling something else renames or reorders the lakes.
    for (const seed of seeds) {
      const { lakes } = landOf(rolledLand({ seed }));
      expect(lakes.length).toBeGreaterThan(10);
      expect(new Set(lakes.map((lake) => lake.id)).size).toBe(lakes.length);
      for (let i = 1; i < lakes.length; i++) expect(lakes[i].nodes).toBeLessThanOrEqual(lakes[i - 1].nodes);
      expect(lakes.filter((lake) => lake.terminal).every((lake) => lake.outflow === null)).toBe(true);
    }
    expect(generateLand(rolledLand({ seed: 7 })).lakes).toEqual(landOf(rolledLand({ seed: 7 })).lakes);
  }, 60_000);

  it("take about a fortieth of the land, not a district of it", () => {
    // Bug: a lake wherever the noise dipped, 13 to 18% of the land under water.
    for (const seed of [1, 7, 42]) {
      const { grid, lakes } = landOf(rolledLand({ seed }));
      let land = 0;
      let wet = 0;
      for (let i = 0; i < grid.height.length; i++) {
        const x = (grid.ix0 + (i % grid.cols)) * grid.step;
        const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
        const under = inLake(lakes, x, y);
        if (under) wet++;
        if (under || grid.height[i] > 0) land++;
      }
      expect(wet / land, `seed ${seed}`).toBeGreaterThan(0.015);
      expect(wet / land, `seed ${seed}`).toBeLessThan(0.035);
    }
  });

  it("name the large ones only, each differently", () => {
    // Bug: every pond lettered, or the great lakes left nameless.
    for (const seed of seeds) {
      const { grid, lakes } = landOf(rolledLand({ seed }));
      for (const lake of lakes) expect(lake.name !== undefined, lake.id).toBe(lake.nodes * grid.step * grid.step >= 220_000_000);
      const names = lakes.flatMap((lake) => lake.name ?? []);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("are not the ocean: no node inside a shore is ocean, so a lake never has a harbour or a mouth of the sea", () => {
    // Bug: a lake's nodes taken for the sea (so harbours and mouths appear on it).
    for (const seed of seeds) {
      const { grid, lakes } = landOf(rolledLand({ seed }));
      const ocean = oceanOf(grid);
      for (const lake of lakes.filter((l) => l.nodes >= 4)) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const [x, y] of lake.ring) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
        for (let r = Math.ceil(y0 / grid.step) - grid.iy0; r <= Math.floor(y1 / grid.step) - grid.iy0; r++) {
          for (let c = Math.ceil(x0 / grid.step) - grid.ix0; c <= Math.floor(x1 / grid.step) - grid.ix0; c++) {
            if (!ringHas(lake.ring, (grid.ix0 + c) * grid.step, (grid.iy0 + r) * grid.step)) continue;
            expect(ocean[r * grid.cols + c], `${lake.id} node ${c},${r}`).toBe(0);
          }
        }
      }
    }
  });

  it("have nobody on them: no settlement stands on the water of a lake, and the ground under it is untouched", () => {
    // Bug: a town founded on a lake because its nodes are land above the sea.
    for (const seed of seeds) {
      const model = landOf(rolledLand({ seed }));
      for (const s of model.settlements) expect(inLake(model.lakes, s.x, s.y), `${s.id} of seed ${seed}`).toBe(false);
    }
    // (The people see a lake as water; the grid itself keeps its heights: the model's grid is the ground's own.)
    const model = landOf(rolledLand({ seed: 7 }));
    const drainage = drain(model.grid, 7);
    expect(drainage.basins.of.some((lake, i) => lake >= 0 && model.grid.height[i] > 0)).toBe(true);
  });

  it("have the same ocean as the sites read", () => {
    // Bug: the drainage's sea and the settlements' ocean drifting apart (a harbour on a lake, or a mouth in a pond).
    const { grid } = landOf(rolledLand({ seed: 7 }));
    expect(seaOf(grid)).toEqual(oceanOf(grid));
  });
});
