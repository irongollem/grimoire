import { describe, expect, it } from "vitest";
import type { Road } from "../../../../src/lib/travel/roads.ts";
import { campaignTerrains, campaignWays } from "../../../../src/rules/travelSpeed.ts";
import type { MapPin } from "../../../../src/types/location.types.ts";
import { parseTravel, travelAnswer, type TravelMap, type TravelMapOf } from "./travel.ts";

const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const [NEVERWINTER, PHANDALIN, LEILON, INN, ISLAND] = [1, 2, 3, 4, 5].map(id);
const road = (n: number, a: string, b: string, distance: number, unit: Road["unit"] = "mi"): Road => ({ id: `r${n}`, from_location_id: a, to_location_id: b, distance, unit, name: "", going: "road", terrain: "road", roll_table_id: null, hours: null });
const map: TravelMap = {
  places: [
    { id: NEVERWINTER, name: "Neverwinter", parentId: null },
    { id: LEILON, name: "Leilon", parentId: null },
    { id: PHANDALIN, name: "Phandalin", parentId: null },
    { id: INN, name: "The Stonehill Inn", parentId: PHANDALIN },
    { id: ISLAND, name: "The Isle", parentId: null },
  ],
  roads: [road(1, NEVERWINTER, LEILON, 24), road(2, LEILON, PHANDALIN, 36)],
  tables: [],
  roadTables: [],
  nestedTables: [],
  food: null,
  terrains: campaignTerrains([]),
  ways: campaignWays([]),
  companionSpeed: () => null,
  openLand: { terrain: "difficult", winding: 1.5 },
  mapOf: async () => null,
};

describe("travelAnswer through portals and wildspace", () => {
  const [SIGIL, ASTRAL, MARS] = [6, 7, 8].map(id);
  const base = (n: number, a: string, b: string) => ({ id: `r${n}`, from_location_id: a, to_location_id: b, unit: "mi" as const, name: "", terrain: "open", roll_table_id: null });
  const gate = (n: number, a: string, b: string, hours: number, name = ""): Road => ({ ...base(n, a, b), name, going: "portal", distance: null, hours });
  const void_ = (n: number, a: string, b: string, distance: number): Road => ({ ...base(n, a, b), going: "space", distance, hours: null });
  const places = [...map.places, { id: SIGIL, name: "Sigil", parentId: null }, { id: ASTRAL, name: "The Astral Sea", parentId: null }, { id: MARS, name: "Mars", parentId: null }];
  const ship = campaignWays([{ key: "bigship", name: "Big ship", kind: "space", speed_feet: null, mph: 4166666.67, companion_id: null, at_home: [], sink: {}, through_the_night: true }]);

  // Bug caught: a portal leg costed by the miles walked (0 miles, 0 hours) or given a distance, so the narrator told a
  // week-long Astral crossing as nothing, or "0 mi".
  it("a portal is not walked: it takes its own time, and a way of only portals gives no distance", async () => {
    const hole = { ...map, places, roads: [gate(1, NEVERWINTER, SIGIL, 240, "the Astral crossing")] };
    const { content } = await travelAnswer(NEVERWINTER, SIGIL, "normal", hole);
    expect(content).toContain("By portal from Neverwinter to Sigil, 10 days of travel");
    expect(content).toContain("The way goes through the Astral crossing, 10 days.");
    expect(content).not.toMatch(/\d mi\b/);
  });

  // Bug caught: a 100-day crossing answered with "call pass_days with 100", which pass_days refuses (60 at most), so
  // the narrator could not carry out the arrival it was told to.
  it("tells a journey longer than one reply can pass in stages, never clamped", async () => {
    const { content } = await travelAnswer(NEVERWINTER, SIGIL, "normal", { ...map, places, roads: [gate(1, NEVERWINTER, SIGIL, 2400, "the long crossing")] });
    expect(content).toContain("100 days on the calendar");
    expect(content).toContain(`at most 60, until 100 have passed in all, and call go_to with ${SIGIL} only in the reply that passes the last of them`);
    expect(content).not.toContain("call pass_days with 100");
  });

  // Bug caught: a gate stepped through at once told as a journey of "0 days", with pass_days asked for 0 (refused).
  it("a portal crossed at once takes no time and asks for no days", async () => {
    const { content } = await travelAnswer(NEVERWINTER, SIGIL, "normal", { ...map, places, roads: [gate(1, NEVERWINTER, SIGIL, 0, "the Sigil gate")] });
    expect(content).toContain("at once: no time passes");
    expect(content).toContain("through the Sigil gate, at once.");
    expect(content).toContain(`call go_to with ${SIGIL}; no days pass, so do not call pass_days`);
    expect(content).not.toContain("call pass_days with 0");
  });

  // Bug caught: a gate that is quicker than the road ignored, because the way was chosen by miles.
  it("takes the quicker way by time: a gate at once beats a long road", async () => {
    const both = { ...map, places, roads: [road(1, NEVERWINTER, SIGIL, 500), gate(2, NEVERWINTER, SIGIL, 0, "the Sigil gate")] };
    expect((await travelAnswer(NEVERWINTER, SIGIL, "normal", both)).content).toContain("By portal");
  });

  // Bug caught: wildspace "walked" on foot in a few hours; the narrator never learned a ship is needed.
  it("wildspace is refused on foot and told why, naming the space ways", async () => {
    const far = { ...map, places, ways: ship, roads: [void_(1, NEVERWINTER, MARS, 140000000)] };
    const { content, isError } = await travelAnswer(NEVERWINTER, MARS, "normal", far);
    expect(isError).toBe(false);
    expect(content).toContain("Only a spelljamming ship crosses wildspace between Neverwinter and Mars; ask again with way: spelljamming_ship (Spelljamming ship), bigship (Big ship).");
    expect(content).not.toContain("By road");
  });

  // Bug caught: the refusal also given where a ship was chosen, or a ship's wildspace speed not used.
  it("a ship crosses wildspace, and the ways line lists it", async () => {
    const far = { ...map, places, ways: ship, roads: [void_(1, NEVERWINTER, MARS, 140000000)] };
    const { content } = await travelAnswer(NEVERWINTER, MARS, "normal", far, "bigship");
    expect(content).toContain("By road from Neverwinter to Mars");
    expect(content).toContain("The way crosses wildspace by big ship.");
    expect(content).toContain("Big ship (way: bigship)");
    expect(content).not.toContain("Only a spelljamming ship");
  });

  // Bug caught: a campaign with no ship way told to ask with a key that does not exist.
  it("says so when the campaign has no space way at all", async () => {
    const plain = { ...map, places, ways: map.ways.filter((w) => w.kind !== "space"), roads: [void_(1, NEVERWINTER, MARS, 100)] };
    expect((await travelAnswer(NEVERWINTER, MARS, "normal", plain)).content).toContain("no way of travelling by spelljamming ship yet");
  });
});

describe("travelAnswer", () => {
  // PHB 2014 "Travel Pace": 24 miles a day at a normal pace. 60 miles is two days and a half: 2 days, 4 hours.
  // Bug caught: a distance or a number of days of the narrator's own, where the campaign's roads say otherwise.
  it("tells the distance along the roads, the time at the pace, the places passed and the nights out", async () => {
    const { content, isError } = await travelAnswer(NEVERWINTER, PHANDALIN, "normal", map);
    expect(isError).toBe(false);
    expect(content).toContain("By road from Neverwinter to Phandalin: 60 mi, 2 days, 4 hours");
    expect(content).toContain("3 days on the calendar");
    expect(content).toContain("The road passes Leilon.");
    expect(content).toContain("2 nights on the road.");
    expect(content).toContain(`call pass_days with 3 and on_the_road true, and go_to with ${PHANDALIN}`);
  });

  // PHB "Travel Pace": difficult terrain halves a day's distance. 24 mi of easy road plus 36 mi of difficult going
  // is 1 day + 3 days of travel at 24 mi a day. Bug caught: the narrator told a mountain pass is as quick as a road.
  it("counts difficult going at half the distance a day, and says how much of the way it is", async () => {
    const hard = { ...map, roads: [road(1, NEVERWINTER, LEILON, 24), { ...road(2, LEILON, PHANDALIN, 36), terrain: "difficult" }] };
    const { content } = await travelAnswer(NEVERWINTER, PHANDALIN, "normal", hard);
    expect(content).toContain("60 mi, 4 days of travel");
    expect(content).toContain("36 mi of difficult going, which slows travel.");
    expect((await travelAnswer(NEVERWINTER, PHANDALIN, "normal", map)).content).not.toContain("difficult going");
  });

  // Rime of the Frostmaiden, Overland Travel: a dogsled over snow goes 1 mph. 24 mi of snow is 24 hours, 3 travel days.
  // Bug caught: the narrator told a sled crosses snow as fast as a road, or the way never reaching the time.
  it("times snow by the way chosen: the dogsled preset at 1 mph, and on foot slower", async () => {
    const snowy = { ...map, roads: [{ ...road(1, NEVERWINTER, LEILON, 24), terrain: "snow" }] };
    const sled = (await travelAnswer(NEVERWINTER, LEILON, "normal", snowy, "dogsled")).content;
    expect(sled).toContain("24 mi, 3 days of travel");
    expect(sled).toContain("24 mi of snow, which slows travel.");
    expect(sled).toContain("They travel by dogsled.");
    expect((await travelAnswer(NEVERWINTER, LEILON, "normal", snowy)).content).toContain("24 mi, 12 days of travel");
  });

  // A campaign's axe beak pulls the sled at home on snow: 50 ft is 5 mph. 40 mi of snow is 8 hours, one travel day.
  // Bug caught: a companion-pulled way timed at the terrain's slowing, or its speed not read from the companion.
  it("times a way a companion pulls by the companion's speed, unslowed on the ground it is at home on", async () => {
    const beak = { ...map, ways: campaignWays([{ key: "beak_sled", name: "Dogsled (axe beak)", kind: "vehicle", speed_feet: null, mph: null, companion_id: "c1", at_home: ["snow"], sink: {}, through_the_night: false }]), companionSpeed: (c: string) => (c === "c1" ? 50 : null) };
    const snowy = { ...beak, roads: [{ ...road(1, NEVERWINTER, LEILON, 40), terrain: "snow" }] };
    const { content } = await travelAnswer(NEVERWINTER, LEILON, "normal", snowy, "beak_sled");
    expect(content).toContain("40 mi, 1 day of travel");
    expect(content).toContain("Dogsled (axe beak) (way: beak_sled)");
  });

  // Bug caught: a made-up way key silently walked, or one the party cannot move by offered to the narrator.
  it("refuses an unknown way naming the known ones, and offers only ways that can move", async () => {
    const refused = await travelAnswer(NEVERWINTER, LEILON, "normal", map, "hovercraft");
    expect(refused.isError).toBe(true);
    expect(refused.content).toContain("dogsled");
    const orphan = { ...map, ways: campaignWays([{ key: "mount", name: "Mount", kind: "ride", speed_feet: null, mph: null, companion_id: "gone", at_home: [], sink: {}, through_the_night: false }]) };
    expect((await travelAnswer(NEVERWINTER, LEILON, "normal", orphan)).content).not.toContain("way: mount");
    expect((await travelAnswer(NEVERWINTER, LEILON, "normal", map)).content).toContain("(way: dogsled)");
  });

  // Bug caught: the DM's own encounter table for a town on the road never offered, so every chance meeting is invented.
  it("lists the campaign's tables for the places the road touches, and none when it keeps none", async () => {
    const withTable = { ...map, tables: [{ id: "t1", name: "Mere of Dead Men", dice: "1d12", entries: [], placeId: LEILON }] };
    expect((await travelAnswer(NEVERWINTER, PHANDALIN, "normal", withTable)).content).toContain("\"Mere of Dead Men\" (1d12, table_id t1) for Leilon");
    expect((await travelAnswer(NEVERWINTER, PHANDALIN, "normal", map)).content).not.toContain("Tables the campaign keeps");
  });

  // Bug caught: the table a road names as its own never offered on that road; or offered on a journey that does
  // not take it.
  it("lists a road's own table for a journey along that road, before the places' tables, and on no other road", async () => {
    const own = { ...map, roadTables: [{ roadId: "r2", table: { id: "t2", name: "The Triboar Trail", dice: "1d8", entries: [] } }], tables: [{ id: "t1", name: "Mere of Dead Men", dice: "1d12", entries: [], placeId: LEILON }] };
    const whole = (await travelAnswer(NEVERWINTER, PHANDALIN, "normal", own)).content;
    expect(whole).toContain("\"The Triboar Trail\" (1d8, table_id t2) for the road from Leilon to Phandalin; \"Mere of Dead Men\"");
    expect((await travelAnswer(NEVERWINTER, LEILON, "normal", own)).content).not.toContain("Triboar");
  });

  // PHB 2014 "Food and Water"; PHB 2024 "Malnutrition". Three days on the calendar is three rations each.
  // Bug caught: the narrator taking the rations with its own tools as well as the table, so they were eaten twice.
  it("tells the narrator to flag the days as on the road and not to take the rations itself", async () => {
    const { content } = await travelAnswer(NEVERWINTER, PHANDALIN, "normal", { ...map, food: "2024" });
    expect(content).toContain("set on_the_road to true");
    expect(content).toContain("so do not take them with your own tools");
  });

  // Bug caught: food counted at a table that never switched the rule on; or one edition's hunger told at the other's table.
  it("says the food a journey takes only where the campaign counts food, with that edition's price for going without", async () => {
    expect((await travelAnswer(NEVERWINTER, PHANDALIN, "normal", map)).content).not.toContain("counts food");
    const old = (await travelAnswer(NEVERWINTER, PHANDALIN, "normal", { ...map, food: "2014" })).content;
    expect(old).toContain("the journey takes 3 rations for each traveller");
    expect(old).toContain("3 + their Constitution modifier");
    const now = (await travelAnswer(NEVERWINTER, PHANDALIN, "normal", { ...map, food: "2024" })).content;
    expect(now).toContain("end of the fifth day");
    expect(now).not.toContain("Constitution modifier");
  });

  // Bug caught: a party in a room of a town told it has no road, because only the town is on one.
  it("starts from the town the party's room is in, and says the place asked for when it arrives", async () => {
    const { content } = await travelAnswer(INN, NEVERWINTER, "normal", map);
    expect(content).toContain("By road from Phandalin to Neverwinter: 60 mi");
  });

  // PHB 2014 "Travel Pace": 30 miles a day at a fast pace, so 24 miles is under a day.
  it("has no night on the road for a journey of under a day", async () => {
    expect((await travelAnswer(NEVERWINTER, LEILON, "fast", map)).content).toContain("no night on the road");
  });

  // Bug caught: no road read as no distance at all, or worse as zero, so the narrator invents one or arrives at once.
  it("says the roads do not say, and forbids a made-up number, when no chain of roads joins the two", async () => {
    const { content, isError } = await travelAnswer(NEVERWINTER, ISLAND, "normal", map);
    expect(isError).toBe(false);
    expect(content).toContain("do not say how far");
    expect(content).not.toMatch(/\d+ mi/);
  });

  // Bug caught: a walk across town told as a journey of no miles and no days.
  it("tells no journey to a place inside the town the party is in", async () => {
    expect((await travelAnswer(PHANDALIN, INN, "normal", map)).content).toContain("there is no journey to tell");
  });

  // Bug caught: an id from another campaign, or a made-up one, answered as if it were a place.
  it("refuses a place that is not of this campaign, and a party that is nowhere", async () => {
    expect((await travelAnswer(NEVERWINTER, id(9), "normal", map)).isError).toBe(true);
    expect((await travelAnswer(null, PHANDALIN, "normal", map)).isError).toBe(true);
  });
});

// The two towns with no road between them stand on the region's map: 1000 by 500 pixels, the scale's reference
// crossing the width for 100 miles. The pins are 0.4 of the width apart, so 40 miles on the map.
describe("travelAnswer by the map's straight line", () => {
  const REGION = id(6);
  const [MARSH, BRIGHT] = [7, 8].map(id);
  const pin = (placeId: string, name: string, x: number): MapPin => ({ child_location_id: placeId, child_name: name, child_type: "city", child_image_url: null, x, y: 0.5, visible_to_players: true });
  const region: TravelMapOf = {
    name: "The Region",
    scale: { unit: "mi", distance: 100, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } },
    pins: [pin(MARSH, "Saltmarsh", 0.2), pin(BRIGHT, "Brightwater", 0.6)],
    size: { width: 1000, height: 500 },
  };
  const placed: TravelMap = {
    ...map,
    places: [...map.places, { id: REGION, name: "The Region", parentId: null }, { id: MARSH, name: "Saltmarsh", parentId: REGION }, { id: BRIGHT, name: "Brightwater", parentId: REGION }],
    mapOf: async (placeId) => (placeId === REGION ? region : null),
  };

  // The line is 40 mi; Off the Road lengthens it to 60 mi over difficult going, half speed: 120 mile-equivalents,
  // 5 travel days at 24 a day. Bug caught: the narrator told the roads do not say where the map plainly does.
  it("tells the line on the map, lengthened over the open land, when no road joins the places", async () => {
    const { content, isError } = await travelAnswer(MARSH, BRIGHT, "normal", placed);
    expect(isError).toBe(false);
    expect(content).toContain("In a straight line on the map of The Region: 60 mi");
    expect(content).toContain("from the 40 mi of the line");
    expect(content).toContain("5 days of travel");
    expect(content).toContain("60 mi of difficult going, which slows travel.");
    expect(content).toContain(`call pass_days with 5 and on_the_road true, and go_to with ${BRIGHT}`);
  });

  // Bug caught: a road answer overridden by the ruler, or the picture fetched for nothing.
  it("a road wins over the map, and the picture is not asked for when a road answers", async () => {
    let asked = 0;
    const withRoad: TravelMap = { ...placed, roads: [...placed.roads, road(3, MARSH, BRIGHT, 55)], mapOf: async () => { asked += 1; return region; } };
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", withRoad);
    expect(content).toContain("By road from Saltmarsh to Brightwater: 55 mi");
    expect(content).not.toContain("straight line");
    expect(asked).toBe(0);
  });

  // Bug caught: the Off the Road switch ignored, so a campaign that turned it off was still told a longer way.
  it("Off the Road off measures the bare line", async () => {
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", { ...placed, openLand: { terrain: "difficult", winding: 1 } });
    expect(content).toContain("In a straight line on the map of The Region: 40 mi, ");
    expect(content).not.toContain("lengthened");
    expect(content).toContain("40 mi of difficult going");
  });

  // Bug caught: a flyer made to wind over ground it flies above, or told how much difficult going it crosses.
  it("a flyer is not lengthened and crosses no ground", async () => {
    const flying: TravelMap = { ...placed, ways: campaignWays([{ key: "skiff", name: "Sky skiff", kind: "air", speed_feet: 300, mph: null, companion_id: null, at_home: [], sink: {}, through_the_night: false }]) };
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", flying, "skiff");
    expect(content).toContain("In a straight line on the map of The Region: 40 mi, ");
    expect(content).not.toContain("lengthened");
    expect(content).not.toContain("difficult going");
    expect(content).toContain("They travel by sky skiff.");
  });

  // Bug caught: a spelljamming ship winding over open land like a walker (60 mi for a 40 mi line).
  it("a spelljamming ship flies the line too, unlengthened", async () => {
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", placed, "spelljamming_ship");
    expect(content).toContain("In a straight line on the map of The Region: 40 mi, ");
    expect(content).not.toContain("difficult going");
  });

  // Bug caught: a flyer sent the long way round by road where the Atlas flies it straight over the map (decision 10),
  // so the table and the place's journey line disagreed about the same trip.
  it("a flyer takes the map's line even where a road joins the places", async () => {
    const flying: TravelMap = { ...placed, roads: [...placed.roads, road(3, MARSH, BRIGHT, 55)], ways: campaignWays([{ key: "skiff", name: "Sky skiff", kind: "air", speed_feet: 300, mph: null, companion_id: null, at_home: [], sink: {}, through_the_night: false }]) };
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", flying, "skiff");
    expect(content).toContain("In a straight line on the map of The Region: 40 mi, ");
    // Walkers still keep to the road.
    expect((await travelAnswer(MARSH, BRIGHT, "normal", flying)).content).toContain("By road from Saltmarsh to Brightwater: 55 mi");
  });

  // Bug caught: a map with no scale (or no readable picture) read as zero miles, and the narrator arrives at once.
  it("a map with no scale falls back to unknown", async () => {
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", { ...placed, mapOf: async () => null });
    expect(content).toContain("do not say how far");
    expect(content).not.toMatch(/\d+ mi/);
  });

  // Bug caught: a pin missing for one end measured from the corner of the map.
  it("falls back to unknown when an end has no pin on the shared map", async () => {
    const { content } = await travelAnswer(MARSH, BRIGHT, "normal", { ...placed, mapOf: async () => ({ ...region, pins: [region.pins[0]] }) });
    expect(content).toContain("do not say how far");
  });

  // Bug caught: a room measured from nowhere because only its town carries a pin on the region's map.
  it("a room stands under its town's pin", async () => {
    const ROOM = id(9);
    const withRoom: TravelMap = { ...placed, places: [...placed.places, { id: ROOM, name: "The Tipsy Gull", parentId: MARSH }] };
    const { content } = await travelAnswer(ROOM, BRIGHT, "normal", withRoom);
    expect(content).toContain("In a straight line on the map of The Region: 60 mi");
  });

  // Bug caught: places in different worlds, sharing nothing, measured against a map that shows neither.
  it("asks for no map when the places share none", async () => {
    let asked = 0;
    const { content } = await travelAnswer(NEVERWINTER, ISLAND, "normal", { ...placed, mapOf: async () => { asked += 1; return region; } });
    expect(content).toContain("do not say how far");
    expect(asked).toBe(0);
  });
});

describe("parseTravel", () => {
  it("takes a place and travels at a normal pace unless told otherwise", () => {
    expect(parseTravel({ to_place_id: PHANDALIN })).toEqual({ ok: true, value: { toPlaceId: PHANDALIN, paceId: "normal", wayKey: null } });
    expect(parseTravel({ to_place_id: PHANDALIN, pace: "slow" })).toEqual({ ok: true, value: { toPlaceId: PHANDALIN, paceId: "slow", wayKey: null } });
  });

  // Bug caught: a name or a pace of the model's own invention passed on to the rules.
  it("refuses what is not an id or not a pace", () => {
    expect(parseTravel({ to_place_id: "Phandalin" }).ok).toBe(false);
    expect(parseTravel({ to_place_id: PHANDALIN, pace: "galloping" }).ok).toBe(false);
    expect(parseTravel({ to_place_id: PHANDALIN, way: "dogsled" })).toEqual({ ok: true, value: { toPlaceId: PHANDALIN, paceId: "normal", wayKey: "dogsled" } });
    expect(parseTravel({ to_place_id: PHANDALIN, way: 3 }).ok).toBe(false);
  });
});
