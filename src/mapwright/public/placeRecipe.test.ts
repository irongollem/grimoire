import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import { generatorFor, importableRecipe, mapRecipePlaces, offersGeneratedMap, parseMapRecipe, parsePlaceRecipe, recipePins, storedRecipe, type MapRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";

const stroke = { id: "s", kind: "river", paths: [[[0, 0], [1, 1]]], radius: 4 };
const pin = { id: "p", kind: "temple", x: 1, y: 2, locationId: "loc-a" };
const lock = {
  id: "l",
  ring: [[0, 0], [1, 0], [1, 1]],
  roads: [],
  lots: [],
  buildings: [],
  landmarks: [],
  squares: [],
  trees: [],
  names: {},
  walls: [],
};
const site = {
  rivers: [{ enter: [0, 0], leave: [1, 1], width: 5 }],
  roads: [{ bearing: 1 }],
  coast: { points: [[0, 0]] },
  name: "Oakford",
};

const stored = (town: object = {}, rest: object = {}) => ({
  maker: "town",
  hand: "quill",
  paint: "flat",
  mood: { light: "night", season: "winter", water: "ice" },
  culture: "elven",
  decline: "waning",
  town: { seed: 7, ...town },
  ...rest,
});
const parsed = (town: object = {}) => parsePlaceRecipe(stored(town))!.town;

describe("parsePlaceRecipe", () => {
  it("keeps a cut's pin with its place, and no angle on it (bug: a reopened map loses where its battle maps were cut)", () => {
    const cut = { id: "c", kind: "cut", x: 3, y: 4, locationId: "loc-b" };
    expect(parsed({ pins: [{ ...cut, angle: 1 }] }).pins).toStrictEqual([cut]);
  });

  it.each([
    ["null", null],
    ["a string", "town"],
    ["an unknown maker", stored({}, { maker: "land" })],
    ["no town", stored({}, { town: undefined })],
    ["no seed", stored({ seed: undefined })],
    ["a seed that is not a number", stored({ seed: "7" })],
    ["a NaN seed", stored({ seed: NaN })],
  ])("reads %s as no map (bug: a malformed column reaches the generator as NaN or crashes it)", (_name, raw) => {
    expect(parsePlaceRecipe(raw)).toBeNull();
  });

  it("keeps a whole recipe as written (bug: a guard so strict it silently drops the DM's strokes, pins or locks)", () => {
    const town = {
      strokes: [stroke],
      pins: [pin],
      population: 900,
      order: 0.2,
      sprawl: 0.1,
      fortification: 0.9,
      greenery: 0,
      locks: [lock],
      site,
      names: { w1: "High Street" },
    };
    expect(parsePlaceRecipe(stored(town))).toEqual(stored(town));
  });

  it("fills what is missing (bug: a slider reads undefined or NaN and the town comes out empty)", () => {
    expect(parsePlaceRecipe(stored({ sprawl: NaN, population: -5, order: "x" }, { hand: "crayon", paint: 3, mood: 4, culture: "orcish", decline: "gone" }))).toEqual({
      maker: "town",
      hand: "quill",
      paint: "watercolour",
      mood: { light: "day", season: "summer", water: "water" },
      culture: "human",
      decline: "none",
      town: {
        seed: 7,
        strokes: [],
        pins: [],
        population: 2800,
        order: null,
        sprawl: 0.5,
        fortification: 0.5,
        greenery: 0.5,
        locks: [],
      },
    });
  });

  it("drops broken list entries (bug: one bad stroke, pin or lock throws inside the generator)", () => {
    const town = parsed({
      strokes: [stroke, { ...stroke, paths: [[[0, "1"]]] }, { ...stroke, kind: "sea" }, { ...stroke, radius: null }, 4],
      pins: [pin, { ...pin, x: null }, { ...pin, kind: "tavern" }],
      locks: [lock, { ...lock, lots: undefined }, { ...lock, ring: [[0]] }],
      names: { a: "A", b: 2 },
    });
    expect([town.strokes, town.pins, town.locks, town.names]).toEqual([[stroke], [pin], [lock], { a: "A" }]);
  });

  it("drops empty and blank names (bug: an imported recipe's empty name hides a street's real label)", () => {
    const town = parsed({ names: { a: "", b: "  ", c: "High Street" } });
    expect(town.names).toEqual({ c: "High Street" });
  });

  it("drops broken site entries (bug: a river without ends crashes the ground stage)", () => {
    const town = parsed({
      site: {
        rivers: [{ width: 3 }, { leave: [1, 1], width: 3 }, { enter: [0, 0], width: 3 }, { enter: [0, 0], leave: [1, 1] }],
        roads: [{}],
        coast: { points: [[0, 0], [1]] },
      },
    });
    expect(town.site).toEqual({ rivers: [], roads: [], coast: { points: [[0, 0]] } });
  });

  it("keeps no river apart from an unstated one (bug: a desert town grows a river on reload)", () => {
    expect(parsed({ site: { rivers: [] } }).site).toEqual({ rivers: [] });
    expect(parsed({ site: {} }).site).toEqual({});
  });
});

describe("the land field", () => {
  const land = { form: "hills", wet: 0.5, sea: { bearing: 1.5, distance: 900 } };

  it("survives a store and reload (bug: a reopened coastal town has lost its sea)", () => {
    const kept = storedRecipe(parsePlaceRecipe(stored({ land }))!);
    expect(parsePlaceRecipe(JSON.parse(JSON.stringify(kept)))!.town.land).toEqual(land);
  });

  it.each(["small", "great"] as const)("keeps that the water is a %s lake (bug: a reopened lake town is on the sea)", (lake) => {
    expect(parsed({ land: { sea: { lake } } }).land).toEqual({ sea: { lake } });
  });

  it("keeps an empty sea (bug: a coast with no side given reloads inland)", () => {
    expect(parsed({ land: { sea: {} } }).land).toEqual({ sea: {} });
  });

  it("drops broken values (bug: a NaN shore or an unknown form reaches the generator)", () => {
    expect(parsed({ land: { form: "cliffs", wet: 7, sea: { bearing: "west", distance: null } } }).land).toEqual({ wet: 1, sea: {} });
    expect(parsed({ land: "coast" }).land).toBeUndefined();
    expect(parsed({ land: { sea: { lake: "ocean" } } }).land).toEqual({ sea: {} });
  });
});

describe("storedRecipe", () => {
  const recipe = (s: object | undefined) => parsePlaceRecipe(stored({ site: s }))!;

  it("drops the town's name and nothing else (bug: the name is stored twice and goes stale on rename)", () => {
    const input = recipe(site);
    const { name: _name, ...rest } = site;
    expect(storedRecipe(input).town.site).toEqual(rest);
    expect(input.town.site?.name).toBe("Oakford");
  });

  it("drops a site that held only the name (bug: an empty site object is left behind)", () => {
    expect("site" in storedRecipe(recipe({ name: "Oakford" })).town).toBe(false);
  });

  it("keeps an empty river list (bug: stripping the name also forgets there is no river)", () => {
    expect(storedRecipe(recipe({ name: "Oakford", rivers: [] })).town.site).toEqual({ rivers: [] });
  });
});

describe("mapRecipePlaces", () => {
  const to = (id: string) => (id === "loc-a" ? "new-a" : null);

  it("renames and drops place links (bug: a restored campaign's pins point into the old one)", () => {
    const raw = stored({ pins: [pin, { ...pin, id: "q", locationId: "gone" }, { id: "r" }] });
    const out = mapRecipePlaces(raw, to) as PlaceRecipe;
    expect(out.town.pins).toStrictEqual([
      { ...pin, locationId: "new-a" },
      { id: "q", kind: "temple", x: 1, y: 2 },
      { id: "r" },
    ]);
    expect(raw.town).toHaveProperty("pins.0.locationId", "loc-a");
  });

  it("renames the places a land's pins stand for (bug: a restored campaign's land pins point into the old one)", () => {
    const raw = { maker: "land", land: { seed: 1, pins: [{ id: "p", kind: "city", x: 0, y: 0, locationId: "loc-a" }, { id: "q", kind: "ruin", x: 0, y: 0, locationId: "gone" }] } };
    const out = mapRecipePlaces(raw, to) as typeof raw;
    expect(out.land.pins).toStrictEqual([{ id: "p", kind: "city", x: 0, y: 0, locationId: "new-a" }, { id: "q", kind: "ruin", x: 0, y: 0 }]);
  });

  it.each([null, "x", { maker: "land", town: { pins: [pin] } }, stored(), stored({ pins: "p" })])(
    "leaves %j alone (bug: an import rewrites or throws on a recipe it does not know)",
    (raw) => {
      expect(mapRecipePlaces(raw, to)).toBe(raw);
    },
  );
});

describe("generatorFor", () => {
  it("gives settlements and districts a town, worlds and lands a land (bug: a continent gets a town or nothing)", () => {
    const types = ["village", "town", "city", "district", "world", "plane", "region", "wilderness", "tavern", "room", "other"] as const;
    expect(types.map(generatorFor)).toEqual(["town", "town", "town", "town", "land", "land", "land", "land", null, null, null]);
  });
});

describe("a land recipe", () => {
  const raw = { maker: "land", land: { seed: 7, pins: [{ id: "a", kind: "city", x: 90_000, y: -5, locationId: "l1" }] } };

  it("is read as a map, and its pins are its own (bug: a land reads as no recipe)", () => {
    expect(recipePins(parseMapRecipe(raw)!)).toEqual(raw.land.pins);
    expect(recipePins(parseMapRecipe(stored({ pins: [{ id: "t", kind: "temple", x: 1, y: 2 }] }))!)).toMatchObject([{ id: "t" }]);
    expect(parseMapRecipe({ maker: "castle" })).toBeNull();
  });

  it("survives a campaign import with its places renamed (bug: a restored world loses its map)", () => {
    const out = importableRecipe(raw, (id) => `new-${id}`)!;
    expect(out.maker).toBe("land");
    expect(recipePins(out as MapRecipe)[0]).toMatchObject({ x: 90_000, locationId: "new-l1" });
  });

  it("is stored as it is, having no town name to strip (bug: Keep throws on a land)", () => {
    const land = parseMapRecipe(raw)!;
    expect(storedRecipe(land)).toEqual(land);
  });
});

describe("a land recipe's edits", () => {
  it("are written by Keep and read back when the place is opened again (bug: a rename or removal lost on reopen)", () => {
    const edits = [{ of: "s-3-4", gone: true }, { of: "p-1--2", name: "The Gap", at: [10, 20] }, { of: "s-5-5", name: "Harrow", tier: 2 }];
    const kept = storedRecipe(parseMapRecipe({ maker: "land", land: { seed: 7, edits } })!);
    const back = parseMapRecipe(JSON.parse(JSON.stringify(kept)))!;
    expect(back.maker === "land" && back.land.edits).toEqual(edits);
  });
});

describe("offersGeneratedMap", () => {
  const bare = { location_type: "town", is_battle_map: false, map_layer_url: null, source_map_id: null, plan_size: null } as const;

  it("offers a bare settlement or district (bug: the offer never appears)", () => {
    for (const location_type of ["town", "village", "city", "district"] as const) {
      expect(offersGeneratedMap({ ...bare, location_type }), location_type).toBe(true);
    }
  });

  it.each([
    ["a tavern", { location_type: "tavern" }],
    ["a room", { location_type: "room" }],
    ["a battle map", { is_battle_map: true }],
    ["a place with a Drawing", { map_layer_url: "https://x/d.png" }],
    ["a place with a drawn source map", { source_map_id: "m1" }],
    ["a place with a Plan", { plan_size: { cols: 3, rows: 2 } }],
  ] as const)("does not offer %s (bug: a generated map over work it would hide or replace)", (_name, over) => {
    expect(offersGeneratedMap({ ...bare, ...over })).toBe(false);
  });
});

describe("brush limits", () => {
  const path = (n: number) => Array.from({ length: n }, (_, i) => [i, 0]);
  const brush = (paths: number[][][], extra: object = {}) => ({ ...stroke, id: "b", kind: "forest", paths, ...extra });

  it("round trips a cliff stroke", () => {
    // Bug: cliff missing from the kinds the parser knows, so a saved cliff vanishes on reload.
    const cliff = { id: "c", kind: "cliff", paths: [[[0, 0], [50, 10]]], radius: 40 };
    expect(parsed({ strokes: [cliff] }).strokes).toEqual([cliff]);
  });

  it("drops a path over 500 points", () => {
    // Bug: one huge path reaches the compiler, which makes a segment for each.
    expect(parsed({ strokes: [brush([path(500)]), brush([path(501)], { id: "x" })] }).strokes.map((s) => s.id)).toEqual(["b"]);
  });

  it("drops a stroke over 2000 points in all, though each path is small", () => {
    // Bug: the per-path limit alone lets 64 paths of 500 through.
    const five = (n: number) => Array.from({ length: 4 }, () => path(n));
    expect(parsed({ strokes: [brush(five(500))] }).strokes).toHaveLength(1);
    expect(parsed({ strokes: [brush([...five(500), path(1)])] }).strokes).toEqual([]);
  });

  it("drops a stroke of over 64 paths", () => {
    // Bug: unbounded pen-downs in one stroke.
    expect(parsed({ strokes: [brush(Array.from({ length: 64 }, () => path(1)))] }).strokes).toHaveLength(1);
    expect(parsed({ strokes: [brush(Array.from({ length: 65 }, () => path(1)))] }).strokes).toEqual([]);
  });

  it("keeps strokes in order until the recipe's budget of 20000 points is spent", () => {
    // Bug: the budget counted per stroke only, so 500 full strokes are stored.
    const full = Array.from({ length: 11 }, (_, i) => brush(Array.from({ length: 4 }, () => path(500)), { id: `s${i}` }));
    expect(parsed({ strokes: full }).strokes.map((s) => s.id)).toEqual(full.slice(0, 10).map((s) => s.id));
  });
});


describe("the mood of a recipe", () => {
  const mood = (m: unknown) => parsePlaceRecipe(stored({}, { mood: m }))!.mood;

  it("reads a recipe stored before moods as the default (bug: an old map comes back at night or with no mood to draw)", () => {
    const old = { maker: "town", hand: "quill", paint: "flat", town: { seed: 7 } };
    expect(parsePlaceRecipe(old)!.mood).toEqual({ light: "day", season: "summer", water: "water" });
    expect(mood("night")).toEqual({ light: "day", season: "summer", water: "water" });
  });

  it("falls back one field at a time (bug: one bad value throws away the other two choices)", () => {
    expect(mood({ light: "dark", season: "autumn", water: "lava" })).toEqual({ light: "day", season: "autumn", water: "lava" });
    expect(mood({ light: "dusk", season: "monsoon", water: "lava" })).toEqual({ light: "dusk", season: "summer", water: "lava" });
    expect(mood({ light: "dusk", season: "spring", water: "mud" })).toEqual({ light: "dusk", season: "spring", water: "water" });
  });

  it("round-trips through what the database holds (bug: keeping a map drops its mood)", () => {
    const recipe = parsePlaceRecipe(stored())!;
    expect(parsePlaceRecipe(JSON.parse(JSON.stringify(recipe)))!.mood).toEqual({ light: "night", season: "winter", water: "ice" });
  });
});

describe("the decline of a recipe", () => {
  const decline = (d: unknown, rest: object = {}) => parsePlaceRecipe(stored({}, { decline: d, ...rest }))!;

  it("reads a recipe stored before decline as none, and an unknown step as none (bug: an old map comes back in ruins, or throws)", () => {
    const old = stored() as Record<string, unknown>;
    delete old.decline;
    expect(parsePlaceRecipe(old)!.decline).toBe("none");
    expect(decline("rubble").decline).toBe("none");
    expect(decline("ruined", { culture: "orcish" })).toMatchObject({ decline: "ruined", culture: "human" });
  });

  it("round-trips every step through what the database holds (bug: keeping a map drops its ruin)", () => {
    for (const d of ["none", "waning", "ruined", "abandoned"] as const) {
      expect(parsePlaceRecipe(JSON.parse(JSON.stringify(decline(d))))!.decline).toBe(d);
    }
  });
});

describe("the culture of a recipe", () => {
  const culture = (c: unknown, rest: object = {}) => parsePlaceRecipe(stored({}, { culture: c, ...rest }))!;

  it("reads a recipe stored before cultures as human (bug: an old map comes back in a culture it never had, or with none to draw)", () => {
    const old = { maker: "town", hand: "quill", paint: "flat", town: { seed: 7 } };
    expect(parsePlaceRecipe(old)!.culture).toBe("human");
    expect(culture(undefined).culture).toBe("human");
  });

  // Bug caught: a town saved in the retired default hand still drawn ruled, a schematic map the DM can no longer pick.
  it("redraws a stored Surveyor town in the quill, and keeps the monk", () => {
    expect(parsePlaceRecipe(stored({}, { hand: "surveyor" }))!.hand).toBe("quill");
    expect(parsePlaceRecipe(stored({}, { hand: "monk" }))!.hand).toBe("monk");
  });

  it("falls back alone (bug: an unknown culture throws away the hand, the paint and the mood with it)", () => {
    const bad = culture("orcish");
    expect(bad.culture).toBe("human");
    expect([bad.hand, bad.paint, bad.mood.light]).toEqual(["quill", "flat", "night"]);
    // And the other way: a bad hand keeps the culture.
    expect(culture("dwarven", { hand: "crayon" })).toMatchObject({ hand: "quill", culture: "dwarven" });
  });

  it("round-trips through what the database holds (bug: keeping a map drops its culture)", () => {
    for (const c of ["human", "dwarven", "elven", "halfling"] as const) {
      const recipe = culture(c);
      expect(parsePlaceRecipe(JSON.parse(JSON.stringify(recipe)))!.culture).toBe(c);
    }
  });
});

describe("a recipe read from a reactive row", () => {
  it("can be sent to the drawing worker (bug: a kept map with paint or pins never draws again)", () => {
    const row = reactive({
      maker: "town",
      town: {
        seed: 1,
        strokes: [{ id: "s", kind: "water", radius: 30, paths: [[[0, 0]]] }],
        pins: [{ id: "p", kind: "place", x: 0, y: 0 }],
        locks: [],
      },
    });
    const parsed = parsePlaceRecipe(row)!;
    expect(parsed.town.strokes).toHaveLength(1);
    expect(() => structuredClone(parsed)).not.toThrow();
  });
});

describe("parsePlaceRecipe's year fields", () => {
  const read = (rest: object) => parsePlaceRecipe(stored({}, rest))!;

  it("keeps what the DM set", () => {
    expect(read({ founded: -40, growth: "late", declineSince: 1472 })).toMatchObject({ founded: -40, growth: "late", declineSince: 1472 });
  });

  it("leaves an old recipe without them, and drops a bad one field by field (bug: an invented year written back)", () => {
    for (const rest of [{}, { founded: "1290", growth: "fast", declineSince: 1.5 }, { founded: 2e9 }]) {
      const keys = Object.keys(read(rest));
      expect(keys).not.toContain("founded");
      expect(keys).not.toContain("growth");
      expect(keys).not.toContain("declineSince");
    }
  });
});

describe("parsePlaceRecipe's declineCause", () => {
  const read = (rest: object) => parsePlaceRecipe(stored({}, rest))!;

  it("keeps a known cause and leaves the field out for an old recipe or a bad value (bug: an invented cause written back, or frost lost on reload)", () => {
    expect(read({ decline: "ruined", declineCause: "frost" })).toMatchObject({ decline: "ruined", declineCause: "frost" });
    for (const rest of [{}, { declineCause: "plague" }, { declineCause: 3 }, { declineCause: null }]) {
      expect(Object.keys(read(rest))).not.toContain("declineCause");
    }
  });
});

describe("a town's record of what its picture letters", () => {
  it("is read back, and stays absent where there is none", () => {
    // Bug: the record lost on reload, so the DM is never told the hidden place is named.
    const town = { maker: "town", town: { seed: 1 } };
    expect(parsePlaceRecipe({ ...town, printed: ["Market Hall"] })!.printed).toEqual(["Market Hall"]);
    expect(parsePlaceRecipe(town)!.printed).toBeUndefined();
  });
});

describe("an imported window", () => {
  it("loses its shared picture (bug: the copy shows players another campaign's picture address)", () => {
    const window = { cx: 1, cy: 2, width: 300 };
    const shared = { url: "https://cdn.example/other/quay.png", host: "a.png", window, name: "Quay", sentence: "District", printed: [] };
    expect(importableRecipe({ maker: "window", window, shared }, () => null)).toStrictEqual({ maker: "window", window });
  });
});

describe("a town's painted harm", () => {
  const burn = { id: "b", kind: "burned", radius: 40, paths: [[[0, 0], [10, 5]]] };
  const read = (scars: unknown) => parsePlaceRecipe(stored({ strokes: [stroke] }, { scars }))!;

  it("is kept beside the town and never among its strokes (bug: a reopened map loses its burn, or the town regrows round it)", () => {
    const recipe = read([burn, { ...burn, id: "f", kind: "flooded" }]);
    expect(recipe.scars).toEqual([burn, { ...burn, id: "f", kind: "flooded" }]);
    expect(recipe.town.strokes).toEqual([stroke]);
    expect(parsePlaceRecipe(stored({ strokes: [burn] }))!.town.strokes).toEqual([]);
  });

  it("drops an unknown kind, and leaves the field out when nothing stays (bug: terrain or an invented harm drawn as a scar)", () => {
    expect(read([burn, { ...burn, kind: "water" }, { ...burn, kind: "plague" }]).scars).toEqual([burn]);
    for (const none of [[], [{ ...burn, kind: "water" }], "burned", undefined]) expect(read(none)).not.toHaveProperty("scars");
  });

  it("holds to the strokes' limits (bug: a hand-edited file hangs the drawing with a scar of any size)", () => {
    const long = Array.from({ length: 501 }, () => [0, 0]);
    expect(read([{ ...burn, paths: [long] }, { ...burn, radius: 2001 }, burn]).scars).toEqual([burn]);
    const heavy = Array.from({ length: 11 }, (_, i) => ({ ...burn, id: `h${i}`, paths: Array.from({ length: 4 }, () => long.slice(0, 500)) }));
    expect(read(heavy).scars).toHaveLength(10);
  });

  it("can be sent to the drawing worker from a reactive row (bug: a kept map with a burn never draws again)", () => {
    const recipe = parsePlaceRecipe(reactive(stored({}, { scars: [burn] })))!;
    expect(() => structuredClone(recipe)).not.toThrow();
  });
});
