import { describe, expect, it } from "vitest";
import { groundsOf, isPortalOnly, journeyBlockedBySpace, journeyByRoad, passingText, roadTableIds, travellersOf } from "./journey";
import { roadPlaceOf } from "./way";
import { roadFromRow, type Road } from "./roads";
import { TERRAIN_PRESETS, WAY_PRESETS, type TravelContext } from "@/rules/travelSpeed";
import type { TravelPaceId } from "@/rules/travelPace";

const ctx = (paceId: TravelPaceId = "normal", wayKey = "on_foot", over: Partial<TravelContext> = {}): TravelContext => ({ paceId, way: WAY_PRESETS.find((w) => w.key === wayKey)!, terrains: TERRAIN_PRESETS, companionSpeed: () => null, ...over });

type RoadRow = Parameters<typeof roadFromRow>[0];
// Built through the app's own row reader, so a fixture holds one measure as a real road does.
const road = (id: string, a: string, b: string, distance: number | null, over: Partial<RoadRow> = {}): Road => {
  const built = roadFromRow({ id, from_location_id: a, to_location_id: b, distance, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null, ...over });
  if (built === null) throw new Error(`fixture ${id} is not a road`);
  return built;
};
// The inn's common room is inside the inn, which is inside Harbour.
const parents: Record<string, string | null> = { "common-room": "inn", inn: "harbour", harbour: null, brightwater: null, farholt: null, island: null };
const parentOf = (id: string): string | null => parents[id] ?? null;
const nameOf = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);
const coast = [road("coast", "harbour", "brightwater", 40), road("ford", "farholt", "brightwater", 15)];

describe("roadPlaceOf", () => {
  // Bug caught: a party standing in a room of an inn told no road leads anywhere, because the room has no road.
  it("puts someone inside a place on that place's roads", () => {
    expect(roadPlaceOf("common-room", parentOf, coast)).toBe("harbour");
    expect(roadPlaceOf("harbour", parentOf, coast)).toBe("harbour");
    expect(roadPlaceOf("island", parentOf, coast)).toBeNull();
  });

  // Bug caught: a place whose parent chain loops (bad data) hanging the page.
  it("stops on a parent chain that loops", () => {
    expect(roadPlaceOf("a", (id) => (id === "a" ? "b" : "a"), coast)).toBeNull();
  });
});

describe("journeyByRoad", () => {
  // 40 + 15 = 55 miles. PHB "Travel Pace": 24 miles a day at a normal pace, so 2 days (48) and 7 miles more,
  // which at 3 miles an hour is 2 hours 20: 3 hours once the part hour is rounded up, as the app writes time.
  it("is the shortest way by road, with the places it passes and the time at the pace", () => {
    const journey = journeyByRoad({ fromId: "common-room", toId: "farholt", roads: coast, parentOf, nameOf, travel: ctx() })!;
    expect(journey.summary).toMatchObject({ distance: 55, unit: "mi", from: { id: "harbour", name: "Harbour" }, to: { id: "farholt", name: "Farholt" } });
    expect(journey.summary.time).toMatchObject({ days: 2, hours: 3, calendarDays: 3 });
    expect(journey.passing).toEqual(["Brightwater"]);
  });

  // Bug caught: "no road" shown as a journey of no distance, or a journey offered to the place the party is in.
  it("is nothing when no chain of roads joins the two, or they are the same place for the road", () => {
    expect(journeyByRoad({ fromId: "harbour", toId: "island", roads: coast, parentOf, nameOf, travel: ctx() })).toBeNull();
    expect(journeyByRoad({ fromId: "common-room", toId: "harbour", roads: coast, parentOf, nameOf, travel: ctx() })).toBeNull();
  });

  // Bug caught: a campaign that measures in kilometres shown its journey in miles.
  it("is written in kilometres when every road of the way is", () => {
    const metric = [road("a", "harbour", "brightwater", 30, { unit: "km" }), road("b", "brightwater", "farholt", 20, { unit: "km" })];
    expect(journeyByRoad({ fromId: "harbour", toId: "farholt", roads: metric, parentOf, nameOf, travel: ctx("fast") })?.summary).toMatchObject({ unit: "km" });
    expect(journeyByRoad({ fromId: "harbour", toId: "farholt", roads: metric, parentOf, nameOf, travel: ctx("fast") })?.summary.distance).toBeCloseTo(50, 6);
    const mixed = [metric[0], road("b", "brightwater", "farholt", 20)];
    expect(journeyByRoad({ fromId: "harbour", toId: "farholt", roads: mixed, parentOf, nameOf, travel: ctx("fast") })?.summary.unit).toBe("mi");
  });
});

describe("passingText", () => {
  it("names the places a road passes", () => {
    expect(passingText([])).toBe("");
    expect(passingText(["Brightwater"])).toBe("by way of Brightwater");
    expect(passingText(["Brightwater", "the Ford", "Millbrook"])).toBe("by way of Brightwater, the Ford and Millbrook");
  });
});

describe("roadTableIds", () => {
  // Bug caught: a table offered for a road the journey does not take, or the same table offered once per stretch.
  it("is the tables of the roads the journey takes, in order, each once", () => {
    const roads = [
      road("r1", "a", "b", 10, { roll_table_id: "coast" }),
      road("r2", "b", "c", 10),
      road("r3", "c", "d", 10, { roll_table_id: "coast" }),
      road("r4", "d", "e", 10, { roll_table_id: "hills" }),
      road("r9", "x", "y", 10, { roll_table_id: "elsewhere" }),
    ];
    expect(roadTableIds({ roadIds: ["r1", "r2", "r3", "r4"] }, roads)).toEqual(["coast", "hills"]);
    expect(roadTableIds({ roadIds: [] }, roads)).toEqual([]);
  });
});

describe("travellersOf", () => {
  const withVillage: Record<string, string | null> = { ...parents, village: "harbour" };
  const parentIn = (id: string): string | null => withVillage[id] ?? null;
  const village = [...coast, road("lane", "village", "farholt", 5)];

  // Bug caught: a member with no place of their own (following the party) left out, so a party of followers set
  // out with nobody and the calendar event and the food line counted no travellers.
  it("counts a member who follows the party as standing where the party is", () => {
    const members = [{ id: "a", current_location_id: null }, { id: "b", current_location_id: "farholt" }];
    expect(travellersOf({ origin: "harbour", members, partyAt: "harbour", parentOf, roads: coast })).toEqual(["a"]);
  });

  // Bug caught: a party standing in a room of the town the road leaves told nobody sets out, because the room is
  // not the road's end.
  it("counts someone inside the place the journey starts from", () => {
    const members = [{ id: "a", current_location_id: null }, { id: "b", current_location_id: "inn" }];
    expect(travellersOf({ origin: "harbour", members, partyAt: "common-room", parentOf, roads: coast })).toEqual(["a", "b"]);
  });

  // Bug caught: a member in a village with roads of its own counted as setting out from the town around it.
  it("does not count someone at a place inside the start that has roads of its own", () => {
    const members = [{ id: "a", current_location_id: "village" }, { id: "b", current_location_id: "inn" }];
    expect(travellersOf({ origin: "harbour", members, partyAt: "harbour", parentOf: parentIn, roads: village })).toEqual(["b"]);
    // Across a map no roads stop the walk up: the village lies under the town's pin.
    expect(travellersOf({ origin: "harbour", members, partyAt: "harbour", parentOf: parentIn, roads: [] })).toEqual(["a", "b"]);
  });

  it("counts nobody when nobody knows where the party is", () => {
    expect(travellersOf({ origin: "harbour", members: [{ id: "a", current_location_id: null }], partyAt: null, parentOf, roads: coast })).toEqual([]);
  });
});

describe("journeyByRoad by terrain and way of travelling", () => {
  const way = [road("marsh", "harbour", "brightwater", 24, { terrain: "difficult" }), road("ford", "brightwater", "farholt", 24)];
  const input = { fromId: "harbour", toId: "farholt", roads: way, parentOf, nameOf };

  // PHB: 24 difficult miles at a normal pace on foot is half speed, so two days; plus 24 plain (one): 3 days.
  // Bug caught: the journey's time taken from the raw miles, so difficult going changed nothing.
  it("takes longer over difficult going, says how much of it there is, and camps by the clock", () => {
    const journey = journeyByRoad({ ...input, travel: ctx() })!;
    expect(journey.summary.time).toMatchObject({ days: 3, hours: 0 });
    expect(journey.grounds).toEqual([{ terrain: "difficult", distance: 24 }]);
    expect(journey.stops).toEqual([{ kind: "night", night: 1 }, { kind: "place", name: "Brightwater" }, { kind: "night", night: 2 }]);
    expect(journey.waterLegs).toBe(false);
  });

  // Rime of the Frostmaiden: by dogsled snow is 1 mph, so 24 snowy miles are 24 hours: three travel days; on snowshoes
  // snow is a third of the speed and half sinking. Bug caught: the way ignored, so a sled crossed snow like a road.
  it("times the way over the ground", () => {
    const snow = [road("pass", "harbour", "farholt", 24, { terrain: "snow" })];
    const by = (wayKey: string) => journeyByRoad({ ...input, roads: snow, travel: ctx("normal", wayKey) })!;
    expect(by("dogsled").summary.time).toMatchObject({ days: 3, hours: 0 });
    expect(by("dogsled").grounds).toEqual([{ terrain: "snow", distance: 24 }]);
    expect(by("snowshoes").summary.time.calendarDays).toBeLessThan(by("on_foot").summary.time.calendarDays);
  });

  // PHB Waterborne Vehicles: the galley's 4 mph over 96 sea miles is 24 hours: three days; on foot four.
  // Bug caught: the way ignored, so a ship crossed the sea at a walking pace.
  it("sails the water legs by the ship, and says there is water", () => {
    const sea = [road("strait", "harbour", "brightwater", 96, { going: "sea" })];
    const base = { fromId: "harbour", toId: "brightwater", roads: sea, parentOf, nameOf };
    const aboard = journeyByRoad({ ...base, travel: ctx("normal", "galley") })!;
    expect(aboard.summary.time.calendarDays).toBe(3);
    expect(aboard.waterLegs).toBe(true);
    expect(journeyByRoad({ ...base, travel: ctx() })!.summary.time.calendarDays).toBe(4);
  });
});

describe("journeys through portals and wildspace", () => {
  const gate = (id: string, a: string, b: string, hours: number, over: Partial<RoadRow> = {}) => road(id, a, b, null, { going: "portal", hours, ...over });
  const void_ = (id: string, a: string, b: string, distance: number) => road(id, a, b, distance, { going: "space", terrain: "open" });
  const base = { parentOf, nameOf };

  // Bug caught: a portal journey shown as 0 mi and 0 hours, the gate's own time lost; or the time scaled by pace.
  it("times a journey through a portal by the portal, and says it is only a portal", () => {
    const roads = [gate("g", "harbour", "farholt", 240)];
    const journey = journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx("slow") })!;
    expect(journey.summary.time).toMatchObject({ days: 10, hours: 0 });
    expect(isPortalOnly(journey, roads)).toBe(true);
    expect(journey.grounds).toEqual([]);
    // A journey with a road in it is not only a portal.
    const mixed = [road("r", "harbour", "brightwater", 24), gate("g", "brightwater", "farholt", 0)];
    const long = journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads: mixed, travel: ctx() })!;
    expect(isPortalOnly(long, mixed)).toBe(false);
    expect(long.summary).toMatchObject({ distance: 24, time: { days: 1, hours: 0 } });
  });

  // Bug caught: a portal's own unit ("mi") turning a way of 24 km into 14.9 mi, though the portal has no distance.
  it("writes the distance in the unit of the roads that have one, not a portal's", () => {
    const roads = [road("r", "harbour", "brightwater", 24, { unit: "km" }), gate("g", "brightwater", "farholt", 0, { unit: "mi" })];
    expect(journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx() })?.summary).toMatchObject({ distance: 24, unit: "km" });
  });

  // Bug caught: the shortest way chosen by miles, so a gate that takes a day lost to 5 miles of marsh that take two.
  it("takes the quickest way, a gate against a long walk", () => {
    const roads = [road("marsh", "harbour", "farholt", 24, { terrain: "difficult" }), gate("g", "harbour", "farholt", 24)];
    expect(journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx() })?.roadIds).toEqual(["g"]);
    const slowGate = [roads[0], gate("g", "harbour", "farholt", 24 * 5)];
    expect(journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads: slowGate, travel: ctx() })?.roadIds).toEqual(["marsh"]);
  });

  // Bug caught: wildspace walked at a walking pace, so a party on foot "arrives" at another world after a few
  // hundred million years, or the journey simply offered.
  it("is nothing for a way that cannot cross wildspace, and is blocked by space rather than by no road", () => {
    const roads = [void_("v", "harbour", "farholt", 150_000_000)];
    const input = { ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx() };
    expect(journeyByRoad(input)).toBeNull();
    expect(journeyBlockedBySpace(input)).toBe(true);
    // No road at all is not "blocked by space".
    expect(journeyBlockedBySpace({ ...input, roads: [road("r", "harbour", "brightwater", 5)], toId: "farholt" })).toBe(false);
  });

  // Bug caught: the spelljamming ship refused the void it alone can cross, or its time taken from its tactical speed.
  it("lets a spelljamming ship cross wildspace at its wildspace speed", () => {
    const roads = [void_("v", "harbour", "farholt", 100_000_000)];
    const input = { ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx("normal", "spelljamming_ship") };
    const journey = journeyByRoad(input)!;
    expect(journey.summary).toMatchObject({ distance: 100_000_000, time: { days: 1, hours: 0 } });
    expect(journey.waterLegs).toBe(false);
    expect(journeyBlockedBySpace(input)).toBe(false);
  });

  // Bug caught: a party on foot sent through the void when a way round exists, because the void was shorter.
  it("goes round the void on foot when a road round exists", () => {
    const roads = [void_("v", "harbour", "farholt", 5), road("r1", "harbour", "brightwater", 24), road("r2", "brightwater", "farholt", 24)];
    expect(journeyByRoad({ ...base, fromId: "harbour", toId: "farholt", roads, travel: ctx() })?.roadIds).toEqual(["r1", "r2"]);
  });

  // Bug caught: a portal's or the void's terrain listed as ground ("12 mi of snow" for a gate), though nobody crosses it.
  it("names no ground for a portal or wildspace", () => {
    const legs = [{ miles: 0, terrain: "snow", going: "portal" }, { miles: 9, terrain: "snow", going: "space" }, { miles: 3, terrain: "snow", going: "track" }];
    expect(groundsOf(legs, "mi")).toEqual([{ terrain: "snow", distance: 3 }]);
  });
});
