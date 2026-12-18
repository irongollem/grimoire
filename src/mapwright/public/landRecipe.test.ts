import { describe, expect, it } from "vitest";
import { parseLandMapRecipe } from "@/mapwright/public/landRecipe";

const stored = {
  maker: "land",
  hand: "quill",
  paint: "flat",
  mood: { light: "night", season: "winter", water: "ice" },
  culture: "dwarven",
  zoning: "filled",
  land: {
    seed: 7,
    strokes: [{ id: "s", kind: "range", radius: 30_000, paths: [[[0, 0], [50_000, 20_000]]] }],
    pins: [{ id: "p", kind: "capital", x: 1000, y: -2000 }],
    landmass: 0.3,
    broken: 0.8,
    climate: { north: 0.1, south: 0.9 },
    growth: 0.4,
  },
};
const landOf = (over: Record<string, unknown>) => parseLandMapRecipe({ ...stored, land: { ...stored.land, ...over } })!.land;

describe("a land recipe read from a file", () => {
  it("keeps every field it was written with (bug: a reopened land forgets a slider, the climate, the year or the zoning)", () => {
    const parsed = parseLandMapRecipe(stored)!;
    expect(parsed).toMatchObject({ maker: "land", hand: "quill", paint: "flat", culture: "dwarven", zoning: "filled" });
    expect(parsed.mood).toEqual({ light: "night", season: "winter", water: "ice" });
    expect(parsed.land).toEqual(stored.land);
  });

  it("is not a town and a town is not it (bug: a town recipe read as a land generates nonsense)", () => {
    expect(parseLandMapRecipe({ maker: "town", town: { seed: 1 } })).toBeNull();
    expect(parseLandMapRecipe({ ...stored, land: { ...stored.land, seed: "x" } })).toBeNull();
    expect(parseLandMapRecipe(null)).toBeNull();
  });

  it("reads each field alone and falls back to today's default (bug: one bad value drops the whole map)", () => {
    const parsed = parseLandMapRecipe({ ...stored, hand: "scribe", zoning: "borders", mood: { light: "dawn", season: "winter" }, land: { seed: 3 } })!;
    expect([parsed.hand, parsed.paint, parsed.zoning]).toEqual(["surveyor", "flat", "edges"]);
    expect(parsed.mood).toEqual({ light: "day", season: "winter", water: "water" });
    expect(parsed.land).toMatchObject({ landmass: 0.5, broken: 0.5, growth: 1, climate: { north: 0.42, south: 0.6 }, strokes: [], pins: [] });
  });

  it("pulls numbers into range (bug: a slider of 50 or a seed of 1e30 reaches the generator)", () => {
    const land = landOf({ seed: 1e30, landmass: 50, broken: -2, growth: 9, climate: { north: -1, south: 7 } });
    expect([land.seed, land.landmass, land.broken, land.growth]).toEqual([4_294_967_295, 1, 0, 1]);
    expect(land.climate).toEqual({ north: 0, south: 1 });
  });

  it("drops what lies far off the sheet or is too wide (bug: one stray point sizes a grid that runs the worker out of memory)", () => {
    const land = landOf({
      pins: [{ id: "a", kind: "city", x: 1e9, y: 0 }, { id: "b", kind: "market", x: 0, y: 0 }],
      strokes: [
        { id: "s", kind: "sea", radius: 100, paths: [[[0, 1e9]]] },
        { id: "t", kind: "sea", radius: 1e9, paths: [[[0, 0]]] },
        { id: "u", kind: "river", radius: 100, paths: [[[0, 0]]] },
      ],
    });
    expect(land.pins).toEqual([]);
    expect(land.strokes).toEqual([]);
  });

  it("accepts a stroke the width of a continent that a town's bound would refuse", () => {
    expect(landOf({ strokes: [{ id: "s", kind: "land", radius: 150_000, paths: [[[0, 0]]] }] }).strokes).toHaveLength(1);
  });

  it("caps every list (bug: ten thousand pins or strokes from a hand-edited file)", () => {
    const pins = Array.from({ length: 2000 }, (_, i) => ({ id: `${i}`, kind: "ruin", x: 0, y: 0 }));
    const strokes = Array.from({ length: 900 }, (_, i) => ({ id: `${i}`, kind: "forest", radius: 100, paths: [[[0, 0]]] }));
    const land = landOf({ pins, strokes });
    expect(land.pins).toHaveLength(500);
    expect(land.strokes).toHaveLength(500);
  });
});
