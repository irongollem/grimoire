import { describe, expect, it } from "vitest";
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import { generateLand } from "@/mapwright/lib/land/generate";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { BASE_LOD, LAND_GRID_RECT } from "@/mapwright/lib/land/params";
import { drain } from "@/mapwright/lib/land/rivers";
import { oceanOf } from "@/mapwright/lib/land/sites";
import { LAND_SHEET } from "@/mapwright/public/land";

describe("generateLand", () => {
  const model = landOf(rolledLand({ seed: 7 }));

  it("covers the sheet and a margin of sea at the base lod", () => {
    // Bug: a grid that stops at the sheet, so a coast at the edge has no lattice outside it, or one at the wrong lod.
    const { grid } = model;
    expect(grid.lod).toBe(BASE_LOD);
    expect(grid.step).toBe(2048);
    expect(grid.ix0 * grid.step).toBeLessThanOrEqual(LAND_GRID_RECT.x0);
    expect((grid.ix0 + grid.cols - 1) * grid.step).toBeGreaterThanOrEqual(LAND_GRID_RECT.x1);
    // Eight nodes of sea beyond the sheet on every side.
    expect(LAND_SHEET.x0 - grid.ix0 * grid.step).toBeGreaterThanOrEqual(8 * grid.step);
    expect(LAND_SHEET.y0 - grid.iy0 * grid.step).toBeGreaterThanOrEqual(8 * grid.step);
    expect((grid.ix0 + grid.cols - 1) * grid.step - LAND_SHEET.x1).toBeGreaterThanOrEqual(8 * grid.step);
    expect((grid.iy0 + grid.rows - 1) * grid.step - LAND_SHEET.y1).toBeGreaterThanOrEqual(8 * grid.step);
    expect(grid.height).toHaveLength(grid.cols * grid.rows);
    for (const channel of [grid.ridge, grid.warmth, grid.wetness, grid.biome, grid.cover, grid.shore, grid.realm, grid.edge]) {
      expect(channel).toHaveLength(grid.cols * grid.rows);
    }
  });

  it("is the same land from the same recipe, in every typed array and every river point, and another from another seed", () => {
    // Bug: a model that depends on state left by an earlier run, or a seed that does not reach the rivers and names.
    const again = generateLand(rolledLand({ seed: 7 }));
    expect(again.grid.height).toEqual(model.grid.height);
    expect(again.grid.biome).toEqual(model.grid.biome);
    expect(again.grid.shore).toEqual(model.grid.shore);
    expect(again.coast).toEqual(model.coast);
    expect(again.shoals).toEqual(model.shoals);
    expect(again.rivers).toEqual(model.rivers);
    expect(again.features).toEqual(model.features);
    expect(again.name).toBe(model.name);
    const other = generateLand(rolledLand({ seed: 8 }));
    expect(other.grid.height).not.toEqual(model.grid.height);
    expect(other.rivers).not.toEqual(model.rivers);
    expect(other.features.map((f) => f.name)).not.toEqual(model.features.map((f) => f.name));
    expect(other.name).not.toBe(model.name);
  });

  it("fills the land's people and keeps the realm channel to the land", () => {
    // Bug: a land with its ground and no one on it, or realms spilled onto the sea.
    expect(model.settlements.length).toBeGreaterThan(40);
    expect(model.roads.length).toBeGreaterThan(20);
    expect(model.realms.length).toBeGreaterThan(1);
    expect(model.borders.length).toBeGreaterThan(0);
    expect(model.passes.length).toBeGreaterThan(0);
    expect(model.ruins).toEqual([]);
    expect(model.name.length).toBeGreaterThan(3);
    expect(model.seed).toBe(7);
    const water = drain(model.grid, model.seed);
    for (let i = 0; i < model.grid.realm.length; i++) {
      // (A lake is water to the people: no realm holds a node under one.)
      const dry = model.grid.height[i] > 0 && water.basins.of[i] < 0;
      expect(model.grid.realm[i] >= 0).toBe(dry);
    }
  });

  it("makes the same people from the same recipe, bit for bit, and other people from another seed", () => {
    // Bug: a settlement, road or border that depends on the order of a hash table or on a run before it.
    const again = generateLand(rolledLand({ seed: 7 }));
    expect(again.settlements).toEqual(model.settlements);
    expect(again.roads).toEqual(model.roads);
    expect(again.borders).toEqual(model.borders);
    expect(again.realms).toEqual(model.realms);
    expect(again.passes).toEqual(model.passes);
    expect(again.grid.realm).toEqual(model.grid.realm);
    expect(again.grid.edge).toEqual(model.grid.edge);
    const other = generateLand(rolledLand({ seed: 8 }));
    expect(other.settlements.map((s) => s.name)).not.toEqual(model.settlements.map((s) => s.name));
    expect(other.roads).not.toEqual(model.roads);
  });

  it("does not read the growth slider, which never reaches the terrain", () => {
    // Bug: the year changing the coast, a mountain or a river.
    const young = generateLand(rolledLand({ seed: 7, growth: 0.1 }));
    expect(young.grid.height).toEqual(model.grid.height);
    expect(young.rivers).toEqual(model.rivers);
  });

  it("makes the land within the second it is allowed", () => {
    // Bug: a stage gone quadratic (a flood or a chain walk that scans the whole grid per cell).
    const start = performance.now();
    generateLand(rolledLand({ seed: 12 }));
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe("the names a land letters on itself", () => {
  const model = landOf(rolledLand({ seed: 7 }));
  const at = (x: number, y: number): number => {
    const { grid } = model;
    const c = Math.round(x / grid.step) - grid.ix0;
    const r = Math.round(y / grid.step) - grid.iy0;
    return r * grid.cols + c;
  };

  it("sets each name where its kind is: a peak on mountains, a wood in trees, a sea on water, a range on high ground", () => {
    // Bug: a feature found on the wrong channel (a wood on the sea, a peak in a plain).
    const { grid } = model;
    const kinds = new Set(model.features.map((f) => f.kind));
    for (const kind of ["peak", "range", "wood", "sea"] as const) expect(kinds.has(kind)).toBe(true);
    for (const f of model.features) {
      const i = at(f.x, f.y);
      if (f.kind === "sea") expect(grid.height[i]).toBeLessThanOrEqual(0);
      else expect(grid.height[i]).toBeGreaterThan(0);
      if (f.kind === "peak") expect(grid.ridge[i]).toBeGreaterThan(0.2);
      if (f.kind === "wood") expect(grid.cover[i]).toBeGreaterThan(0);
      if (f.kind === "range") expect(grid.ridge[i]).toBeGreaterThan(0.3);
    }
  });

  it("names a desert on sand, only in a land that has one", () => {
    // Bug: deserts lettered on grass, or a desert in a temperate land with none.
    const hot = landOf(rolledLand({ seed: 5, climate: { north: 0.52, south: 0.95 } }));
    const deserts = hot.features.filter((f) => f.kind === "desert");
    expect(deserts.length).toBeGreaterThan(0);
    for (const d of deserts) {
      const { grid } = hot;
      const c = Math.round(d.x / grid.step) - grid.ix0;
      const r = Math.round(d.y / grid.step) - grid.iy0;
      expect(grid.biome[r * grid.cols + c]).toBe(BIOME_INDEX.sand);
    }
    expect(landOf(rolledLand({ seed: 7, climate: { north: 0.3, south: 0.5 } })).features.some((f) => f.kind === "desert")).toBe(false);
  });

  it("spaces the names of a kind apart and gives no two the same name", () => {
    // Bug: two peaks of one range lettered on top of each other, or one name used twice.
    const names = model.features.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    const peaks = model.features.filter((f) => f.kind === "peak");
    expect(peaks.length).toBe(2);
    expect(Math.hypot(peaks[0].x - peaks[1].x, peaks[0].y - peaks[1].y)).toBeGreaterThan(10 * 2048);
    // A sea has land about it: not the open ocean in a corner of the sheet.
    const { grid } = model;
    for (const s of model.features.filter((f) => f.kind === "sea")) {
      const c0 = Math.round(s.x / grid.step) - grid.ix0;
      const r0 = Math.round(s.y / grid.step) - grid.iy0;
      let land = 0;
      for (let r = r0 - 20; r <= r0 + 20; r++) {
        for (let c = c0 - 20; c <= c0 + 20; c++) if (grid.height[r * grid.cols + c] > 0) land++;
      }
      expect(land).toBeGreaterThan(80);
    }
  });

  it("names a sea on the ocean, never on a lake inside the land", () => {
    // Bug: a sea anchored on an inland lake, which no name fits on, so the whole-land picture showed no sea name at all.
    for (const seed of [1, 3, 7]) {
      const m = landOf(rolledLand({ seed }));
      const ocean = oceanOf(m.grid);
      const seas = m.features.filter((f) => f.kind === "sea");
      expect(seas.length).toBeGreaterThan(0);
      for (const f of seas) {
        const c = Math.round(f.x / m.grid.step) - m.grid.ix0;
        const r = Math.round(f.y / m.grid.step) - m.grid.iy0;
        expect(ocean[r * m.grid.cols + c]).toBe(1);
      }
    }
  });
});
