import { describe, expect, it, vi } from "vitest";
import { landGround } from "@/mapwright/lib/land/ground";
import { groundOf } from "@/mapwright/lib/land/grid";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { LAND_GRID_RECT, BASE_LOD } from "@/mapwright/lib/land/params";
import { inLake } from "@/mapwright/lib/land/lakes";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandModel, LandRecipe, LandRiver } from "@/mapwright/public/land";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

const SEEDS = [7, 11];
const STEPS = [0, 0.5, 1];

function landShare(model: LandModel, pick: (i: number) => boolean): number {
  const { grid } = model;
  let land = 0;
  let hit = 0;
  for (let i = 0; i < grid.height.length; i++) {
    if (grid.height[i] <= 0) continue;
    land++;
    if (pick(i)) hit++;
  }
  return hit / land;
}

/** The same check the rivers test makes: a stream ends in the ocean, in a lake it names or on a stream it joins. */
function endsRight(model: LandModel, river: LandRiver, ocean: Uint8Array): boolean {
  const { grid } = model;
  const [x, y] = river.points[river.points.length - 1];
  if (river.joins) {
    const target = model.rivers.find((other) => other.id === river.joins);
    return target !== undefined && nearestOnPolyline(target.points, x, y).distance < 1;
  }
  if (river.lake) {
    const lake = model.lakes.find((l) => l.id === river.lake);
    return lake !== undefined && (inLake([lake], x, y) || nearestOnPolyline([...lake.ring, lake.ring[0]], x, y).distance < grid.step);
  }
  if (!river.sea) return false;
  const c = Math.round(x / grid.step) - grid.ix0;
  const r = Math.round(y / grid.step) - grid.iy0;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (ocean[(r + dr) * grid.cols + c + dc] === 1) return true;
  return false;
}

const make = (seed: number, over: Partial<LandRecipe>) => landOf(rolledLand({ seed, ...over }));

describe("Rugged", () => {
  it("raises the mountains with the slider and leaves the coast where it was", () => {
    // Bug: the dial scaled the whole ground (or the mountains where the land is only just above the sea), so a
    // rugged land had a different shore from a gentle one: the DM's landmass would shift under the Rugged slider.
    for (const seed of SEEDS) {
      const low = make(seed, { rugged: 0.2 });
      const high = make(seed, { rugged: 1 });
      const share = (m: LandModel) => landShare(m, (i) => m.grid.ridge[i] > 0.3);
      expect(share(high), `seed ${seed}`).toBeGreaterThan(share(low));
      expect(Math.max(...high.grid.ridge)).toBeGreaterThan(Math.max(...low.grid.ridge));
      // The raw ground, before the breach cuts any bowl: where it is above the sea is the coast.
      const raw = (rugged: number) => groundOf(landGround(rolledLand({ seed, rugged })), LAND_GRID_RECT, BASE_LOD).height.map((h) => (h > 0 ? 1 : 0));
      expect(raw(1)).toEqual(raw(0.2));
    }
  });
});

describe("Wet", () => {
  it("makes more rivers and more lakes at the wet end than the dry, and every river still ends in the sea, a lake or a river", () => {
    // Bug: the rain dial scaled flow but not what a bowl may hold (or the reverse), so wetter gave no more water, or
    // a lake that was kept lost its outflow and a stream ended on dry land.
    for (const seed of SEEDS) {
      const dry = make(seed, { wet: 0 });
      const wet = make(seed, { wet: 1 });
      expect(wet.rivers.length, `rivers of ${seed}`).toBeGreaterThan(dry.rivers.length);
      expect(wet.lakes.length, `lakes of ${seed}`).toBeGreaterThan(dry.lakes.length);
      for (const model of [dry, wet]) {
        const ocean = seaOf(model.grid);
        for (const river of model.rivers) expect(endsRight(model, river, ocean), `${river.id} of ${seed}`).toBe(true);
      }
    }
  });
});

describe("Wooded", () => {
  it("raises the wood cover with the slider and moves no biome", () => {
    // Bug: the dial was applied to the wetness the biome reads (so a forest slider turned grass to jungle), or
    // it moved the wood the wrong way.
    for (const seed of SEEDS) {
      const models = STEPS.map((wooded) => make(seed, { wooded }));
      const shares = models.map((m) => landShare(m, (i) => m.grid.cover[i] !== 0));
      expect(shares[1], `seed ${seed}`).toBeGreaterThan(shares[0]);
      expect(shares[2]).toBeGreaterThan(shares[1]);
      expect(models[0].grid.biome).toEqual(models[1].grid.biome);
      expect(models[2].grid.biome).toEqual(models[1].grid.biome);
    }
  });
});
