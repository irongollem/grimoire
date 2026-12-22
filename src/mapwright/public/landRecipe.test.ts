import { describe, expect, it } from "vitest";
import { DEFAULT_DECLINE } from "@/mapwright/public/ink";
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
    settled: 0.2,
    rugged: 0.9,
    wet: 0.1,
    wooded: 0.7,
    realms: 4,
    contested: 0.7,
    holds: [{ id: "h", ring: [[0, 0], [5000, 0], [0, 5000]] }],
    edits: [{ of: "s-3-4", name: "Hollow", tier: 2, at: [1000, 2000] }, { of: "p-1-1", gone: true }],
  },
  decline: "ruined",
  declineCause: "frost",
};
const landOf = (over: Record<string, unknown>) => parseLandMapRecipe({ ...stored, land: { ...stored.land, ...over } })!.land;

describe("a land recipe read from a file", () => {
  it("keeps every field it was written with (bug: a reopened land forgets a slider, the climate, the year or the zoning)", () => {
    const parsed = parseLandMapRecipe(stored)!;
    expect(parsed).toMatchObject({ maker: "land", hand: "quill", paint: "flat", culture: "dwarven", zoning: "filled", decline: "ruined", declineCause: "frost" });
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

describe("the M2b land fields", () => {
  const DEFAULTS = { settled: 0.5, rugged: 0.5, wet: 0.5, wooded: 0.5, realms: 3, contested: 0, holds: [], edits: [] };
  const NEW = ["settled", "rugged", "wet", "wooded", "realms", "contested", "holds", "edits"] as const;
  const editsOf = (edits: unknown) => landOf({ edits }).edits;

  it("a recipe stored before the fields existed reads as one with the defaults written out (bug: an old map rolls a different land)", () => {
    const old = { ...stored.land } as Record<string, unknown>;
    for (const key of NEW) delete old[key];
    const bare = { ...stored, land: old } as Record<string, unknown>;
    delete bare.decline;
    delete bare.declineCause;
    const written = { ...stored, land: { ...old, ...DEFAULTS }, decline: DEFAULT_DECLINE } as Record<string, unknown>;
    delete written.declineCause;
    expect(parseLandMapRecipe(bare)).toEqual(parseLandMapRecipe(written));
    expect(parseLandMapRecipe(bare)!.land).toMatchObject(DEFAULTS);
  });

  it("pulls the sliders and the realm count into range (bug: realms 99 or 2.6 reaches the realm stage)", () => {
    expect(landOf({ settled: 9, rugged: -1, wet: "x", wooded: 2 })).toMatchObject({ settled: 1, rugged: 0, wet: 0.5, wooded: 1 });
    expect([landOf({ realms: 99 }).realms, landOf({ realms: 0 }).realms, landOf({ realms: 2.6 }).realms, landOf({ realms: "3" }).realms]).toEqual([5, 1, 3, 3]);
  });

  it("pulls Contested into range, and reads a stranger as no history (bug: 9 asks for nine takes a dial step, or a kept land starts to move)", () => {
    expect([landOf({ contested: 9 }).contested, landOf({ contested: -1 }).contested, landOf({ contested: "1" }).contested]).toEqual([1, 0, 0]);
  });

  it("drops a hold it cannot use and keeps the rest (bug: a two-point ring, a NaN, a repeated id or a 25th hold reaches the generator)", () => {
    const ring = [[0, 0], [1000, 0], [0, 1000]];
    const bad = [
      { id: "two", ring: ring.slice(0, 2) },
      { id: "nan", ring: [[0, 0], [NaN, 0], [0, 1]] },
      { id: "far", ring: [[0, 0], [9e9, 0], [0, 1]] },
      { id: 5, ring },
      { id: "many", ring: Array.from({ length: 65 }, (_, i) => [i, i * i]) },
      { id: "text", ring: "ring" },
      null,
    ];
    const kept = landOf({ holds: [...bad, { id: "a", ring, extra: 1 }, { id: "a", ring }] }).holds;
    expect(kept).toEqual([{ id: "a", ring }]);
    expect(landOf({ holds: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, ring })) }).holds).toHaveLength(24);
    expect(landOf({ holds: {} }).holds).toEqual([]);
  });

  it("stops reading a list of holds that is only noise (bug: a file with a million bad entries is walked to the end)", () => {
    const noise = [...Array.from({ length: 200 }, () => null), { id: "late", ring: [[0, 0], [1, 0], [0, 1]] }];
    expect(landOf({ holds: noise }).holds).toEqual([]);
  });

  it("reads a decline and a cause alone, and keeps neither a stranger (bug: a stored cause with no ink is kept)", () => {
    const parsed = parseLandMapRecipe({ ...stored, decline: "doomed", declineCause: "plague" })!;
    expect(parsed.decline).toBe("none");
    expect("declineCause" in parsed).toBe(false);
  });

  it("keeps good edits, and a gone entry carries nothing else (bug: a removed place keeps a name and comes back)", () => {
    expect(editsOf([{ of: "s-3-4", name: "  Hollow ", tier: 2, at: [5, 6], junk: 1 }, { of: "r--2-7", gone: true, name: "x", tier: 1, at: [1, 1] }, { of: "p-0-0", name: "High Pass", tier: 3 }])).toEqual([
      { of: "s-3-4", name: "Hollow", tier: 2, at: [5, 6] },
      { of: "r--2-7", gone: true },
      { of: "p-0-0", name: "High Pass" },
    ]);
  });

  it("drops an entry for each rule it breaks (bug: a hostile edit reaches the generator)", () => {
    const ok = { of: "s-1-1", name: "A", tier: 1 };
    const dropped = [
      { ...ok, of: "x-1-1" },
      { ...ok, of: "s-1" },
      { ...ok, of: "s-12345-1" },
      { ...ok, of: "s-1-1-1" },
      { ...ok, of: 7 },
      { ...ok, name: "" },
      { ...ok, name: "   " },
      { ...ok, name: "x".repeat(81) },
      { ...ok, name: undefined },
      { ...ok, tier: 4 },
      { ...ok, tier: 1.5 },
      { ...ok, tier: undefined },
      { ...ok, gone: false, name: "" },
      "s-1-1",
      null,
    ];
    for (const bad of dropped) expect(editsOf([bad]), JSON.stringify(bad)).toEqual([]);
    expect(editsOf([ok])).toEqual([ok]);
  });

  it("drops a tier from a pass or a ruin, and a move off the sheet from any entry (bug: a pass with a tier, a pin outside the sheet)", () => {
    expect(editsOf([{ of: "p-1-1", name: "A", tier: 2 }, { of: "s-2-2", name: "B", tier: 0, at: [1e9, 0] }, { of: "r-3-3", name: "C", at: [1, 2, 3] }])).toEqual([
      { of: "p-1-1", name: "A" },
      { of: "s-2-2", name: "B", tier: 0 },
      { of: "r-3-3", name: "C" },
    ]);
  });

  it("the first entry per id wins, a bad first one does not count (bug: a later duplicate overrides, or an invalid one shadows)", () => {
    expect(editsOf([{ of: "s-1-1", name: "", tier: 1 }, { of: "s-1-1", name: "Second", tier: 1 }, { of: "s-1-1", name: "Third", tier: 2 }])).toEqual([{ of: "s-1-1", name: "Second", tier: 1 }]);
    expect(editsOf([{ of: "s-1-1", gone: true }, { of: "s-1-1", name: "Back", tier: 1 }])).toEqual([{ of: "s-1-1", gone: true }]);
  });

  it("keeps at most 500 edits and a non-list is none (bug: a recipe of 100k edits slows every roll)", () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ of: `s-${i}-0`, name: "n", tier: 0 }));
    expect(editsOf(many)).toHaveLength(500);
    expect(editsOf("nope")).toEqual([]);
    expect(editsOf({ of: "s-1-1", name: "A", tier: 1 })).toEqual([]);
  });
});

describe("a land recipe's record of what its picture letters", () => {
  it("is read back, texts only and bounded, and stays absent where there is none", () => {
    // Bug: the record lost on reload, so no warning; or an absent record read as "nothing is named".
    expect(parseLandMapRecipe({ ...stored, printed: ["Ashford", 4, " ", "x".repeat(5_000)] })!.printed).toEqual(["Ashford", expect.stringMatching(/^x{1,1000}$/)]);
    expect(parseLandMapRecipe({ ...stored, printed: Array.from({ length: 3_000 }, () => "a") })!.printed).toHaveLength(2_000);
    expect(parseLandMapRecipe(stored)!.printed).toBeUndefined();
  });
});
