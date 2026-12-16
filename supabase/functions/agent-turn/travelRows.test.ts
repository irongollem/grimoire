import { describe, expect, it } from "vitest";
import { foodEdition, travelMapFrom } from "./travelRows.ts";

// A `location_roads` row as the select returns it; each test names only what it is about.
const roadRow = (over: Record<string, unknown>) => ({ from_location_id: "x", to_location_id: "y", distance: 1, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null, ...over });
const base = { places: [], roads: [], placed: [], rations: null, terrains: [], ways: [], companions: [], line: { openLand: { terrain: "difficult", winding: 1.5 }, mapOf: async () => null }, gameSystem: "dnd5e-2024" as string | null };
const table = { id: "t", name: "Wolves", dice: "1d6", entries: [] };

describe("foodEdition", () => {
  it("is the edition of a 5e system and nothing for another", () => {
    expect([foodEdition("dnd5e-2014"), foodEdition("dnd5e-2024"), foodEdition("pf2e"), foodEdition(null)]).toEqual(["2014", "2024", null, null]);
  });
});

describe("travelMapFrom", () => {
  // Bug caught: the straight line's inputs dropped between the loader and the map the narrator reads.
  it("carries the open land and the map reader through", async () => {
    const mapOf = async () => null;
    const map = travelMapFrom({ ...base, line: { openLand: { terrain: "snow", winding: 2 }, mapOf } });
    expect(map.openLand).toEqual({ terrain: "snow", winding: 2 });
    expect(map.mapOf).toBe(mapOf);
  });

  it("counts food only when the rations rule is switched on", () => {
    expect(travelMapFrom({ ...base, rations: { enabled: true } }).food).toBe("2024");
    expect(travelMapFrom({ ...base, rations: { enabled: false } }).food).toBeNull();
    expect(travelMapFrom(base).food).toBeNull();
  });

  it("a road whose distance is not a number is not a road to travel by; a numeric string is", () => {
    const { roads } = travelMapFrom({ ...base, roads: [roadRow({ id: "a", distance: "12" }), roadRow({ id: "b", distance: "far" }), roadRow({ id: "c", distance: 3 })] });
    expect(roads.map((r) => [r.id, r.distance])).toEqual([["a", 12], ["c", 3]]);
  });

  // Bug caught: a portal's null distance turned into 0 by Number(null), or the portal dropped for having no distance,
  // so a gate was never a way; and its crossing time lost.
  it("a portal row with null distance survives, with its time", () => {
    const { roads } = travelMapFrom({ ...base, roads: [roadRow({ id: "g", distance: null, hours: "36", going: "portal" }), roadRow({ id: "h", distance: null, hours: 0, going: "portal" })] });
    expect(roads.map((r) => [r.id, r.distance, r.hours])).toEqual([["g", null, 36], ["h", null, 0]]);
  });

  // Bug caught: a half-written portal (no time) or a road with no distance read as a free way.
  it("drops a portal without a time and a road without a distance", () => {
    const { roads } = travelMapFrom({ ...base, roads: [roadRow({ id: "p", distance: null, hours: null, going: "portal" }), roadRow({ id: "r", distance: null, hours: null, going: "road" }), roadRow({ id: "s", distance: 1e6, hours: null, going: "space" })] });
    expect(roads.map((r) => r.id)).toEqual(["s"]);
  });

  // Bug caught: a snowbound road read as plain road because the terrain did not survive the row's shaping.
  it("a road keeps the terrain its row names", () => {
    const { roads } = travelMapFrom({ ...base, roads: [roadRow({ id: "a", distance: 1, terrain: "snow" }), roadRow({ id: "b", distance: 1, terrain: "road" })] });
    expect(roads.map((r) => r.terrain)).toEqual(["snow", "road"]);
  });

  // Bug caught: the campaign's own terrain or way ignored, so a table that wrote "snow is x1/2" is told the preset's 1/3;
  // or a companion's speed lost, so a way it pulls cannot move.
  it("lays the campaign's terrains and ways over the presets and reads a companion's speed", () => {
    const out = travelMapFrom({
      ...base,
      terrains: [{ key: "snow", name: "Packed snow", factor: 0.5, sink: 1 }],
      ways: [{ key: "beak_sled", name: "Dogsled (axe beak)", kind: "vehicle", speed_feet: null, mph: null, companion_id: "c1", at_home: ["snow"], sink: {}, through_the_night: false }],
      companions: [{ id: "c1", speed: 50, speed_line: "50 ft." }, { id: "griffon", speed: 30, speed_line: "30 ft., fly 80 ft." }],
    });
    expect(out.terrains.find((t) => t.key === "snow")?.factor).toBe(0.5);
    expect(out.ways.map((w) => w.key)).toContain("beak_sled");
    expect([out.companionSpeed("c1", "vehicle"), out.companionSpeed("gone", "vehicle")]).toEqual([50, null]);
    // A flying mount travels at its fly speed, and a walker has none. Bug caught: a griffon flying at its 30 ft walk.
    expect([out.companionSpeed("griffon", "air"), out.companionSpeed("c1", "air")]).toEqual([80, null]);
  });

  it("keeps a road's own table apart from the road row, whether the join gave an object or a one-element array", () => {
    const out = travelMapFrom({ ...base, roads: [roadRow({ id: "a", distance: 1, roll_table: table }), roadRow({ id: "b", distance: 1, roll_table: [table] }), roadRow({ id: "c", distance: 1, roll_table: null })] });
    expect(out.roadTables.map((r) => r.roadId)).toEqual(["a", "b"]);
    expect(out.roads[0]).not.toHaveProperty("roll_table");
  });

  it("a table placed on a place is tied to that place; a placement with no table is dropped", () => {
    const out = travelMapFrom({ ...base, placed: [{ location_id: "L", roll_table: [table] }, { location_id: "M", roll_table: null }] });
    expect(out.tables.map((t) => [t.id, t.placeId])).toEqual([["t", "L"]]);
  });
});

describe("travelMapFrom, weighted tables (#1449)", () => {
  // Bug caught: a placed weighted table's entries dropped because the row's null die never reached the reader.
  it("keeps a weighted table's entries, placed or on a road", () => {
    const weighted = { id: "w", name: "Weather", dice: null, entries: [{ label: "Rain", weight: 3 }] };
    const out = travelMapFrom({ ...base, placed: [{ location_id: "L", roll_table: weighted }], roads: [roadRow({ id: "a", distance: 1, roll_table: weighted })] });
    expect([out.tables[0].entries.length, out.roadTables[0].table.entries.length, out.tables[0].dice]).toEqual([1, 1, null]);
  });
});
