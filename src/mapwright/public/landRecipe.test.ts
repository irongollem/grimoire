import { describe, expect, it } from "vitest";
import { LAND_STROKE_COST_BUDGET, parseLandMapRecipe } from "@/mapwright/public/landRecipe";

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

  // Bug caught: a land saved in the retired default hand still drawn ruled, a schematic map the DM can no longer pick.
  it("redraws a stored Surveyor land in the quill", () => {
    expect(parseLandMapRecipe({ ...stored, hand: "surveyor" })!.hand).toBe("quill");
  });

  it("reads each field alone and falls back to today's default (bug: one bad value drops the whole map)", () => {
    const parsed = parseLandMapRecipe({ ...stored, hand: "scribe", zoning: "borders", mood: { light: "dawn", season: "winter" }, land: { seed: 3 } })!;
    expect([parsed.hand, parsed.paint, parsed.zoning]).toEqual(["quill", "flat", "edges"]);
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

  it("bounds what a recipe's brushes cost, not only how many there are (bug: 500 strokes of 40 points at 200 km took 13.4 s on every slider step)", () => {
    const point = (i: number) => [i * 1000, i * 500];
    const hostile = Array.from({ length: 500 }, (_, i) => ({ id: `${i}`, kind: "sea", radius: 200_000, paths: [Array.from({ length: 40 }, (_, k) => point(k))] }));
    const kept = landOf({ strokes: hostile }).strokes;
    const cost = kept.reduce((sum, s) => sum + s.paths[0].length * (s.radius / 1000) ** 2, 0);
    expect(cost).toBeLessThanOrEqual(LAND_STROKE_COST_BUDGET);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(60);
  });

  it("keeps every brush of an honest drawing (bug: a budget so tight that a map drawn by hand loses strokes)", () => {
    const hand = Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, kind: "forest", radius: 20_000, paths: [Array.from({ length: 50 }, (_, k) => [k * 1000, i * 500])] }));
    expect(landOf({ strokes: hand }).strokes).toHaveLength(200);
  });

  it("keeps the points of a whole recipe under a bound (bug: 100 strokes of 500 points each each pass the per-stroke limit and sum past the recipe's)", () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ id: `${i}`, kind: "forest", radius: 1000, paths: [Array.from({ length: 500 }, (_, k) => [k * 100, i * 100])] }));
    const kept = landOf({ strokes: many }).strokes;
    expect(kept.reduce((sum, s) => sum + s.paths[0].length, 0)).toBeLessThanOrEqual(20_000);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(100);
  });

  it("keeps a pin's id, kind, place and the child it stands for, and nothing else (bug: a number for locationId, a name and a stray key reached the generator)", () => {
    const pins = [
      { id: "a", kind: "capital", x: 1, y: 2, locationId: "loc-1", name: "Harstead", house: { x: 1 }, extra: true },
      { id: "b", kind: "city", x: 3, y: 4, locationId: 5 },
      { id: "c", kind: "ruin", x: 5, y: 6, name: 7 },
    ];
    expect(landOf({ pins }).pins).toEqual([
      { id: "a", kind: "capital", x: 1, y: 2, locationId: "loc-1" },
      { id: "b", kind: "city", x: 3, y: 4 },
      { id: "c", kind: "ruin", x: 5, y: 6 },
    ]);
  });
});
