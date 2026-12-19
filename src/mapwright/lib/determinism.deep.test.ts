/*
 * A stored land is its recipe drawn again (#1456 decision 9): the output of two seeds, pinned. The source scan that
 * holds the same promise is in determinism.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { landDetail } from "@/mapwright/lib/land/detail";
import { generateLand } from "@/mapwright/lib/land/generate";
import { rolledLand } from "@/mapwright/lib/land/landKit";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

/** FNV-1a over the exact bytes of the numbers, so one bit of difference shows. */
function fold(values: Iterable<number>): number {
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (const byte of bytes) h = Math.imul(h ^ byte, 0x01000193);
  return h >>> 0;
}

/** Every number and every character of a value, in order: a name or an id is held as well as a coordinate. */
function flat(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (typeof value === "boolean") out.push(value ? 1 : 0);
  else if (typeof value === "string") {
    out.push(value.length);
    for (let i = 0; i < value.length; i++) out.push(value.charCodeAt(i));
  } else if (ArrayBuffer.isView(value)) out.push(...Array.from(value as unknown as ArrayLike<number>));
  else if (Array.isArray(value)) for (const item of value) flat(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) flat(item, out);
  return out;
}

/** The digests of a land and of a 40 km window of it, one per part of the model. */
function landDigests(seed: number) {
  const recipe = rolledLand({ seed });
  const model = generateLand(recipe);
  const seat = model.settlements.find((s) => s.tier === 3) ?? model.settlements[0];
  const detail = landDetail(model, recipe, { cx: seat.x, cy: seat.y, width: 40_000 });
  const of = (value: unknown) => fold(flat(value));
  return {
    height: of(model.grid.height),
    biome: of(model.grid.biome),
    realm: of(model.grid.realm),
    rivers: of(model.rivers),
    lakes: of(model.lakes),
    coast: of(model.coast),
    settlements: of(model.settlements),
    roads: of(model.roads),
    borders: of(model.borders),
    realms: of(model.realms),
    passes: of(model.passes),
    ruins: of(model.ruins),
    hamlets: of(detail.hamlets),
    tracks: of(detail.tracks),
    fields: of(detail.fields),
    brooks: of(detail.brooks),
  };
}

/** Neither land has a ruin (only a pin makes one), so `ruins` is the digest of nothing in both. */
const PINNED_LAND_7 = {
  height: 2989846708,
  biome: 3982199925,
  realm: 1858653528,
  rivers: 2231219942,
  lakes: 3758378224,
  coast: 1682723964,
  settlements: 3912237253,
  roads: 3845352505,
  borders: 4168286419,
  realms: 2504546921,
  passes: 2808065244,
  ruins: 2166136261,
  hamlets: 4152967253,
  tracks: 3674560822,
  fields: 527490070,
  brooks: 2231552420,
};
const PINNED_LAND_11 = {
  height: 2308463589,
  biome: 1213033816,
  realm: 3114573349,
  rivers: 3516008855,
  lakes: 2706859550,
  coast: 2876904175,
  settlements: 2458691670,
  roads: 4042288200,
  borders: 3505614370,
  realms: 4091900764,
  passes: 12363374,
  ruins: 2166136261,
  hamlets: 4132794999,
  tracks: 2961440089,
  fields: 362406796,
  brooks: 3768798697,
};

describe("Mapwright draws the same land everywhere", () => {
  /*
   * A land is stored as its recipe and drawn again: these are what two seeds make, part by part, so a change shows
   * which part moved. A change in any of these redraws every stored land. Change one only on purpose.
   */
  it("still makes the lands of seeds 7 and 11 as it did", () => {
    // Bug: a change to the ground, the drainage, the people or the region's rules that moves every stored land.
    expect(landDigests(7)).toEqual(PINNED_LAND_7);
    expect(landDigests(11)).toEqual(PINNED_LAND_11);
  });
});
