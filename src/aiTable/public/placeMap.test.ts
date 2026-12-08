import { describe, expect, it } from "vitest";
import { goTarget, siteOf, type PlaceForMap } from "./placeMap";

function place(id: string, parent: string | null, mapped = false): PlaceForMap {
  return {
    id,
    parent_id: parent,
    map_url: mapped ? "https://cdn.test/map.webp" : null,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_calibration: null,
    plan_size: null,
  };
}
const index = (...places: PlaceForMap[]) => new Map(places.map((p) => [p.id, p]));

describe("siteOf", () => {
  const none = new Map<string, string>();

  it("is the place itself when it has a map, even if the site that traces it has one too", () => {
    // Bug caught: preferring the traced site over the place's own map, so a room-sized battle map shows the whole site.
    expect(siteOf("room", index(place("room", "dungeon", true), place("dungeon", null, true)), new Map([["room", "dungeon"]]))).toBe("room");
  });

  it("follows the site whose map traces the place as a room", () => {
    // Bug caught: a room with no map of its own reading as unmapped while a site draws it.
    expect(siteOf("room", index(place("room", null), place("dungeon", null, true)), new Map([["room", "dungeon"]]))).toBe("dungeon");
  });

  it("ignores a mapped ancestor that does not trace the place", () => {
    // Bug caught: climbing parent_id to a city's map, so a tavern the map never drew counted as mapped (#1419).
    expect(siteOf("tavern", index(place("tavern", "city"), place("city", null, true)), none)).toBeNull();
  });

  it("is null when the tracing site has no map layer or is not loaded", () => {
    // Bug caught: returning a site that has nothing to draw, or one the caller never read.
    expect(siteOf("room", index(place("room", null), place("dungeon", null)), new Map([["room", "dungeon"]]))).toBeNull();
    expect(siteOf("room", index(place("room", null)), new Map([["room", "dungeon"]]))).toBeNull();
  });

  it("is null for no place, and for a place that is not loaded", () => {
    // Bug caught: a throw, or a stale site, while the story has no place or its row is still loading.
    expect(siteOf(null, index(), none)).toBeNull();
    expect(siteOf("ghost", index(place("a", null, true)), none)).toBeNull();
  });
});

describe("goTarget", () => {
  const base = { busy: false, currentRoomId: "a", clickedRoomId: "b", reachable: new Set(["a", "b"]) as ReadonlySet<string> | null };

  it("hands over a reachable other room", () => {
    expect(goTarget(base)).toBe("b");
  });

  it("is null while a turn is being answered", () => {
    // Bug caught: the player walking the party while the narrator is still answering.
    expect(goTarget({ ...base, busy: true })).toBeNull();
  });

  it("is null for the room the party is already in, and for no room", () => {
    // Bug caught: a click inside the current room being told to the story as a move.
    expect(goTarget({ ...base, clickedRoomId: "a" })).toBeNull();
    expect(goTarget({ ...base, clickedRoomId: null })).toBeNull();
  });

  it("is null for a room the doors do not lead to", () => {
    // Bug caught: walking through a locked door by clicking the room behind it.
    expect(goTarget({ ...base, reachable: new Set(["a"]) })).toBeNull();
  });

  it("allows any room when the doors make no claim", () => {
    // Bug caught: a site with no doors drawn locking the party into its first room.
    expect(goTarget({ ...base, reachable: null })).toBe("b");
  });
});
