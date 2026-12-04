import { describe, expect, it } from "vitest";
import { otherEnd, portalTimeText, roadFromRow, roadsFrom, roadText, type Road } from "./roads";

type RoadRow = Parameters<typeof roadFromRow>[0];
// Built through the app's own row reader, so a fixture holds one measure as a real road does.
const road = (id: string, a: string, b: string, distance: number | null, over: Partial<RoadRow> = {}): Road => {
  const built = roadFromRow({ id, from_location_id: a, to_location_id: b, distance, hours: null, unit: "mi", name: "", going: "road", terrain: "road", roll_table_id: null, ...over });
  if (built === null) throw new Error(`fixture ${id} is not a road`);
  return built;
};

describe("roadsFrom", () => {
  // Bug caught: a road entered from the other town's end missing from this town's entry (a road reads from both
  // ends), or a road between two other places listed here.
  it("lists the roads that touch a place, whichever end they were entered from, nearest first", () => {
    const roads = [road("r1", "harbour", "farholt", 60), road("r2", "brightwater", "harbour", 40), road("r3", "brightwater", "farholt", 20)];
    expect(roadsFrom("harbour", roads).map((r) => [r.road.id, r.otherId])).toEqual([["r2", "brightwater"], ["r1", "farholt"]]);
    expect(otherEnd(roads[2], "harbour")).toBeNull();
  });

  // Bug caught: 60 km sorted after 40 miles, though it is the shorter road.
  it("compares a road in kilometres by its real length", () => {
    const roads = [road("r1", "a", "b", 40), road("r2", "a", "c", 60, { unit: "km" })];
    expect(roadsFrom("a", roads).map((r) => r.road.id)).toEqual(["r2", "r1"]);
  });
});

describe("roadText", () => {
  // Bug caught: a nameless road reading "40 mi by ", or a road's name left out of its line.
  it("reads as a book writes it, in the app's one way of writing a distance", () => {
    expect(roadText(road("r", "a", "b", 40, { unit: "mi", name: "the coast road", going: "road", terrain: "road" }))).toBe("40 mi by the coast road");
    expect(roadText(road("r", "a", "b", 12, { unit: "km", name: " ", going: "track", terrain: "road" }))).toBe("12 km by track");
  });

  // Bug caught: a difficult road listed like any other, so the DM adding it sees no sign it was kept.
  it("says when the going is difficult", () => {
    expect(roadText(road("r", "a", "b", 12, { unit: "mi", name: "the marsh path", going: "track", terrain: "difficult" }))).toBe("12 mi by the marsh path, difficult going");
    expect(roadText(road("r", "a", "b", 30, { unit: "mi", name: "", going: "track", terrain: "snow" }))).toBe("30 mi by track, snow");
  });

  // Bug caught: the campaign's own word for a ground ignored, so a DM who renamed snow "deep drift" read "snow".
  it("names the ground by the campaign's word for it, and a ground of its own that no preset knows", () => {
    const names: Record<string, string> = { snow: "Deep drift", bog: "Bog" };
    const nameOf = (key: string): string | null => names[key] ?? null;
    expect(roadText(road("r", "a", "b", 30, { unit: "mi", name: "", going: "track", terrain: "snow" }), nameOf)).toBe("30 mi by track, deep drift");
    expect(roadText(road("r", "a", "b", 8, { unit: "mi", name: "", going: "track", terrain: "bog" }), nameOf)).toBe("8 mi by track, bog");
    expect(roadText(road("r", "a", "b", 8, { unit: "mi", name: "", going: "road", terrain: "road" }), nameOf)).toBe("8 mi by road");
  });
});

describe("portals and wildspace in the road's words", () => {
  const text = (over: Partial<RoadRow>) => roadText(road("r", "a", "b", over.going === "portal" ? null : 40, over));

  // Bug caught: a portal read "null mi by portal", or its terrain named though nobody walks it.
  it("reads a portal by its time, with no distance and no ground", () => {
    expect(text({ going: "portal", hours: 0, terrain: "snow" })).toBe("a portal, crossed at once");
    expect(text({ going: "portal", hours: 240 })).toBe("a portal, 10 days");
    expect(text({ going: "portal", hours: 1, name: "the Sigil gate" })).toBe("by the Sigil gate, 1 hour");
    expect(text({ going: "portal", hours: 36 })).toBe("a portal, 36 hours");
    expect(portalTimeText(24)).toBe("1 day");
  });

  // Bug caught: a stretch of void read as a road ("150,000,000 mi by road"), or its ground named.
  it("reads wildspace as a distance through wildspace", () => {
    expect(text({ going: "space", distance: 150_000_000, terrain: "snow" })).toBe("150,000,000 mi through wildspace");
    expect(text({ going: "space", distance: 150_000_000, name: "the Void Run" })).toBe("150,000,000 mi by the Void Run");
  });

  // Bug caught: a row holding the wrong measure for its going taken as a road, so a portal walked as 0 miles or a
  // road with no distance printed "null mi"; or a numeric column (a string over the wire) read as no road.
  it("reads a row as a road only when it holds its going's one measure", () => {
    const row = { id: "r", from_location_id: "a", to_location_id: "b", unit: "mi", name: "", terrain: "road" };
    expect(roadFromRow({ ...row, going: "road", distance: null, hours: null })).toBeNull();
    expect(roadFromRow({ ...row, going: "portal", distance: null, hours: null })).toBeNull();
    expect(roadFromRow({ ...row, going: "road", distance: "40.00", hours: null })).toMatchObject({ distance: 40, hours: null });
    expect(roadFromRow({ ...row, going: "portal", distance: null, hours: "0" })).toMatchObject({ distance: null, hours: 0 });
    expect(roadFromRow({ ...row, going: "flying carpet", distance: 4, hours: null })).toBeNull();
  });

  // Bug caught: a portal sorted among the distances as 0 miles, so it always came first; or a portal with a
  // longer wait listed before a shorter one.
  it("lists the roads nearest first, then the portals quickest first", () => {
    const roads = [
      road("p-slow", "a", "b", null, { going: "portal", hours: 240 }),
      road("far", "a", "c", 90),
      road("p-fast", "a", "d", null, { going: "portal", hours: 0 }),
      road("near", "a", "e", 5),
    ];
    expect(roadsFrom("a", roads).map((r) => r.road.id)).toEqual(["near", "far", "p-fast", "p-slow"]);
  });
});
