import { describe, expect, it } from "vitest";
import { placesPassed, shortestWay, stopsOf, stopsOfTimed } from "./way";
import { roadFromRow, type Road } from "./roads";

type RoadRow = Parameters<typeof roadFromRow>[0];
// Built through the app's own row reader, so a fixture holds one measure as a real road does.
const road = (id: string, a: string, b: string, distance: number | null, over: Partial<RoadRow> = {}): Road => {
  const built = roadFromRow({ id, from_location_id: a, to_location_id: b, distance, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null, ...over });
  if (built === null) throw new Error(`fixture ${id} is not a road`);
  return built;
};

// Harbour to Farholt: 60 miles direct by the pass, or 40 + 15 by way of Brightwater.
const coast = [road("pass", "harbour", "farholt", 60), road("coast", "harbour", "brightwater", 40), road("ford", "farholt", "brightwater", 15)];

describe("shortestWay", () => {
  // Bug caught: the direct road always taken, though the way round is shorter.
  it("goes by whichever places make the way shortest, and names them", () => {
    const way = shortestWay("harbour", "farholt", coast)!;
    expect(way.miles).toBe(55);
    expect(way.legs.map((leg) => `${leg.from}>${leg.to}`)).toEqual(["harbour>brightwater", "brightwater>farholt"]);
    expect(placesPassed(way)).toEqual(["brightwater"]);
  });

  // Bug caught: a road only usable from the end it was entered at.
  it("travels a road from either end", () => {
    expect(shortestWay("farholt", "harbour", coast)?.miles).toBe(55);
    expect(shortestWay("brightwater", "harbour", coast)?.legs.map((leg) => leg.roadId)).toEqual(["coast"]);
  });

  // Bug caught: two roads between the same towns treated as one, with the longer one winning by being entered last.
  it("takes the shorter of two roads between the same places", () => {
    const two = [road("long", "a", "b", 30), road("short", "a", "b", 20), road("longer", "a", "b", 40)];
    expect(shortestWay("a", "b", two)).toMatchObject({ miles: 20, legs: [{ roadId: "short" }] });
  });

  // Bug caught: kilometres added to miles as if they were the same.
  it("adds roads in different units by their real length", () => {
    const mixed = [road("r1", "a", "b", 10), road("r2", "b", "c", 16.09344, { unit: "km" })];
    expect(shortestWay("a", "c", mixed)?.miles).toBeCloseTo(20, 6);
  });

  // Bug caught: "no road" reported as a journey of no miles.
  it("says there is no way when no chain of roads joins two places", () => {
    expect(shortestWay("harbour", "island", coast)).toBeNull();
    expect(shortestWay("harbour", "island", [...coast, road("lonely", "island", "rock", 5)])).toBeNull();
    expect(shortestWay("harbour", "harbour", coast)).toEqual({ miles: 0, legs: [] });
  });

  // Bug caught: the answer changing with the order the roads were entered in.
  it("prefers the way with fewer legs between two of the same length", () => {
    const tie = [road("a-m", "a", "m", 10), road("m-b", "m", "b", 10), road("direct", "a", "b", 20)];
    expect(shortestWay("a", "b", tie)?.legs.map((leg) => leg.roadId)).toEqual(["direct"]);
    expect(shortestWay("a", "b", [...tie].reverse())?.legs.map((leg) => leg.roadId)).toEqual(["direct"]);
  });
});

describe("stopsOf", () => {
  const way = { miles: 60, legs: [
    { roadId: "r1", from: "a", to: "b", miles: 24, fixedHours: null, name: "", going: "road" as const, terrain: "road" },
    { roadId: "r2", from: "b", to: "c", miles: 36, fixedHours: null, name: "", going: "road" as const, terrain: "road" },
  ] };

  // PHB 2014 "Travel Pace": 24 miles a day at a normal pace. 60 miles: nights after 24 and 48; the town at 24.
  // Bug caught: the party camping a stone's throw short of the town it reached that evening.
  it("orders the places passed and the nights, a place reached at day's end before that night", () => {
    expect(stopsOf(way, 24)).toEqual([{ kind: "place", placeId: "b" }, { kind: "night", night: 1 }, { kind: "night", night: 2 }]);
  });

  // Bug caught: a night counted after the last day's march, on arrival.
  it("has no night for the day the journey ends on", () => {
    expect(stopsOf({ miles: 48, legs: [{ roadId: "r", from: "a", to: "b", miles: 48, fixedHours: null, name: "", going: "road" as const, terrain: "road" }] }, 24)).toEqual([{ kind: "night", night: 1 }]);
    expect(stopsOf({ miles: 20, legs: [{ roadId: "r", from: "a", to: "b", miles: 20, fixedHours: null, name: "", going: "road" as const, terrain: "road" }] }, 24)).toEqual([]);
  });
});

describe("stopsOfTimed", () => {
  const leg = (id: string, from: string, to: string, miles: number, terrain = "road") => ({ roadId: id, from, to, miles, fixedHours: null, name: "", going: "road" as const, terrain });

  // 24 difficult miles at a normal pace is two travel days: a night after the first 8 hours at 12 miles in, not at 24.
  // Bug caught: nights still placed by raw miles, so a marsh crossing showed one night too few.
  it("places nights by travel time, so difficult miles count double", () => {
    const way = { miles: 24, legs: [leg("r", "a", "b", 24, "difficult")] };
    expect(stopsOfTimed(way, (l) => (l.miles / 24) * 8 * (l.terrain === "difficult" ? 2 : 1))).toEqual([{ kind: "night", night: 1 }]);
    expect(stopsOf(way, 24)).toEqual([]);
  });

  // Bug caught: a town reached exactly at the day's end ordered after that night, or a night after the last stretch.
  it("keeps a place reached at day's end before that night and none on arrival", () => {
    const way = { miles: 48, legs: [leg("r1", "a", "b", 24), leg("r2", "b", "c", 24)] };
    expect(stopsOfTimed(way, (l) => l.miles / 3)).toEqual([{ kind: "place", placeId: "b" }, { kind: "night", night: 1 }]);
  });
});

describe("shortestWay with portals and a cost", () => {
  const gate = (id: string, a: string, b: string, hours: number) => road(id, a, b, null, { going: "portal", hours });

  // Bug caught: a portal leg given the miles of nothing-known (NaN), or its time lost so the way could not time it.
  it("takes a portal as a leg of no miles that keeps its time", () => {
    const way = shortestWay("a", "b", [road("r", "a", "m", 10), gate("g", "m", "b", 48)])!;
    expect(way.miles).toBe(10);
    expect(way.legs.map((leg) => [leg.miles, leg.fixedHours])).toEqual([[10, null], [0, 48]]);
  });

  // Bug caught: the cost replaced by miles, so a gate that is quicker than the long road was passed over, or the
  // default (no cost) changed for plain roads.
  it("minimises the cost it is given, and miles when it is given none", () => {
    const roads = [road("long", "a", "b", 100), gate("gate", "a", "b", 5)];
    expect(shortestWay("a", "b", roads)?.legs[0].roadId).toBe("gate");
    const byHours = (r: Road) => (r.going === "portal" ? (r.hours ?? 0) : (r.distance ?? 0) / 10);
    expect(shortestWay("a", "b", [road("long", "a", "b", 20), gate("slow", "a", "b", 5)], { cost: byHours })?.legs[0].roadId).toBe("long");
  });

  // Bug caught: a road the cost calls impassable taken anyway, so a party on foot crossed the void.
  it("does not take a road whose cost is null, and finds another way round or none", () => {
    const roads = [road("void", "a", "b", 5, { going: "space" }), road("a-c", "a", "c", 50), road("c-b", "c", "b", 50)];
    const cost = (r: Road) => (r.going === "space" ? null : (r.distance ?? 0));
    expect(shortestWay("a", "b", roads, { cost })?.legs.map((leg) => leg.roadId)).toEqual(["a-c", "c-b"]);
    expect(shortestWay("a", "b", [roads[0]], { cost })).toBeNull();
  });
});
