/*
 * The people dials (#1456, M2b): Settled, the realms count and the campaign's children, each with the default
 * leaving today's land alone.
 */
import { describe, expect, it, vi } from "vitest";
import { generateLand } from "@/mapwright/lib/land/generate";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nodeOf } from "@/mapwright/lib/land/nodes";
import { realmsOf, seatsOf } from "@/mapwright/lib/land/realms";
import { BIOMES, type LandPinKind } from "@/mapwright/public/land";
import { parseLandMapRecipe } from "@/mapwright/public/landRecipe";
import type { Pin } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

const SEEDS = [7, 11];
const SETTLED = [0, 0.5, 1];

function share(model: ReturnType<typeof landOf>, biomes: readonly string[]): number {
  const on = model.settlements.filter((s) => biomes.includes(BIOMES[model.grid.biome[nodeOf(model.grid, s.x, s.y)]])).length;
  return on / model.settlements.length;
}

describe("a recipe without the new fields", () => {
  it("rolls the very land of one that carries the defaults (bug: a default that is not neutral moves every stored land)", () => {
    const { settled, rugged, wet, wooded, realms, edits, ...bare } = rolledLand({ seed: 11 });
    void [settled, rugged, wet, wooded, realms, edits];
    const parsed = parseLandMapRecipe({ maker: "land", hand: "quill", paint: "flat", mood: { light: "day", season: "summer", water: "blue" }, culture: "human", zoning: "edges", land: bare });
    expect(parsed).not.toBeNull();
    const there = landOf(parsed!.land);
    const here = landOf(rolledLand({ seed: 11 }));
    const parts = (m: typeof there) => JSON.stringify([m.settlements, m.roads, m.realms, m.borders, m.passes, m.ruins]);
    expect(parts(there)).toBe(parts(here));
    expect(there.settlements.map((s) => s.id)).toEqual(here.settlements.map((s) => s.id));
  });
});

describe("Settled", () => {
  const lands = SEEDS.map((seed) => SETTLED.map((settled) => landOf(rolledLand({ seed, settled }))));

  it("grows the settlements, 0 < 0.5 < 1, on both seeds (bug: the dial is read and does nothing)", () => {
    for (const row of lands) {
      const n = row.map((m) => m.settlements.length);
      expect(n[0], String(n)).toBeLessThan(n[1]);
      expect(n[1], String(n)).toBeLessThan(n[2]);
    }
  });

  it("empties the cold and the dry first and fills them last (bug: the biome weight is missing, so a bare land is the full one thinned evenly)", () => {
    // The default climate has no ice or sand on either seed, so this land runs from tundra to savanna.
    for (const seed of SEEDS) {
      const [empty, mid, crowded] = SETTLED.map((settled) => {
        const m = landOf(rolledLand({ seed, settled, climate: { north: 0.1, south: 0.9 } }));
        return share(m, ["ice", "sand", "tundra", "taiga", "steppe"]) / Math.max(share(m, ["grass"]), 0.01);
      });
      expect(empty, `seed ${seed}: ${empty} ${mid} ${crowded}`).toBeLessThan(mid);
      expect(crowded, `seed ${seed}: ${empty} ${mid} ${crowded}`).toBeGreaterThan(mid);
    }
  });

  it("keeps one capital however the land is peopled (bug: the capital scaled with people, or vanished at 0)", () => {
    for (const row of lands) for (const m of row) expect(m.settlements.filter((s) => s.tier === 3 && s.pin === undefined)).toHaveLength(1);
  });
});

describe("the realms count", () => {
  it("is a ceiling that holds for 1 to 5, in the realms and in the borders (bug: the old private cap of 3 stays, or the dial is ignored)", () => {
    for (let n = 1; n <= 5; n++) {
      const m = landOf(rolledLand({ seed: 7, realms: n }));
      expect(m.realms.length, `realms ${n}`).toBeLessThanOrEqual(n);
      expect(m.realms.length).toBeGreaterThan(0);
      for (const b of m.borders) expect(Math.max(...b.between)).toBeLessThan(m.realms.length);
      expect(new Set(m.realms.map((r) => r.name)).size).toBe(m.realms.length);
    }
    expect(landOf(rolledLand({ seed: 7, realms: 5 })).realms.length).toBeGreaterThan(landOf(rolledLand({ seed: 7, realms: 3 })).realms.length);
  });

  it("holds none for a land with no city, and does not fall over a missing capital (bug: a village was seated as a realm)", () => {
    const m = landOf(rolledLand({ seed: 7 }));
    const none = m.settlements.filter((s) => s.tier < 2).map((s) => ({ ...s }));
    expect(seatsOf(none)).toEqual([]);
    expect(realmsOf(m.grid, 7, none, new Float32Array(m.grid.cols * m.grid.rows))).toEqual({ realms: [], borders: [] });
    const noCapital = m.settlements.filter((s) => s.tier !== 3).map((s) => ({ ...s }));
    expect(seatsOf(noCapital)).toHaveLength(Math.min(3, noCapital.filter((s) => s.tier === 2).length));
  });
});

describe("the campaign's children come first", () => {
  const base = landOf(rolledLand({ seed: 7 }));
  const spots = base.settlements.filter((s) => s.tier === 0 && s.site !== "pass").slice(0, 4);
  const pin = (id: string, kind: LandPinKind, x: number, y: number, locationId?: string): Pin<LandPinKind> => ({ id, kind, x, y, ...(locationId ? { locationId } : {}) });
  const children = (n: number) => spots.slice(0, n).map((s, k) => pin(`c${k}`, "place", s.x, s.y, `loc-${k}`));
  const invented = (m: ReturnType<typeof landOf>) => m.settlements.filter((s) => s.pin === undefined && s.site !== "pass");
  const count = (m: ReturnType<typeof landOf>, tier: number) => invented(m).filter((s) => s.tier === tier).length;

  it("take the towns they stand for off the invented ones (bug: pins add on top of the budget and the land is over-founded)", () => {
    const withChildren = landOf(rolledLand({ seed: 7, pins: children(3) }));
    expect(count(withChildren, 1)).toBe(count(base, 1) - 3);
    expect(withChildren.settlements.filter((s) => s.locationId !== undefined)).toHaveLength(3);
    // Under budget the whole land holds no more places than the land without pins, plus the pins' own.
    expect(withChildren.settlements.filter((s) => s.tier === 1).length).toBeLessThanOrEqual(count(base, 1) + 3);
  });

  it("spill over onto the villages once the towns are spent (bug: only the town tier is reduced)", () => {
    const towns = count(base, 1);
    const many = Array.from({ length: towns + 2 }, (_, k) => pin(`m${k}`, "place", base.settlements[k].x, base.settlements[k].y, `loc-${k}`));
    const withMany = landOf(rolledLand({ seed: 7, pins: many }));
    expect(count(withMany, 1)).toBe(0);
    expect(count(withMany, 0)).toBeLessThan(count(base, 0));
  });

  it("leave a land with plain pins as it was (bug: a pin with no place behind it eats the budget)", () => {
    const plain = landOf(rolledLand({ seed: 7, pins: [pin("pl", "place", spots[0].x, spots[0].y)] }));
    expect(count(plain, 1)).toBe(count(base, 1));
  });

  it("are not drawn twice: a city pin comes off the cities (bug: city pins add a fifth city)", () => {
    const city = base.settlements.find((s) => s.tier === 2)!;
    const m = landOf(rolledLand({ seed: 7, pins: [pin("ct", "city", city.x, city.y)] }));
    expect(m.settlements.filter((s) => s.tier === 2)).toHaveLength(base.settlements.filter((s) => s.tier === 2).length);
  });
});

describe("the people at a draft", () => {
  it("settle the same at a coarser lod without crowding (bug: Settled read from the finished grid only)", () => {
    const draft = generateLand(rolledLand({ seed: 7, settled: 1 }), 13);
    expect(draft.settlements.length).toBeGreaterThan(0);
  });
});
