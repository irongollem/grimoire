import { describe, it, expect } from "vitest";
import { partyRoomInSite, reachableRoomIds, siteReachability } from "./siteRun";
import type { DoorEdge } from "./siteRun";

function door(overrides: Partial<DoorEdge> = {}): DoorEdge {
  return {
    id: "door-1",
    from_location_id: "room-a",
    to_location_id: "room-b", leads_out: false,
    is_one_way: false,
    starts_locked: false,
    ...overrides,
  };
}

describe("partyRoomInSite", () => {
  it("is null when the campaign has no location at all", () => {
    expect(partyRoomInSite(null, ["room-a", "room-b"])).toBeNull();
  });

  it("is null when the party is at the site itself, not one of its rooms", () => {
    expect(partyRoomInSite("site-id", ["room-a", "room-b"])).toBeNull();
  });

  it("is null when the party is somewhere else entirely", () => {
    expect(partyRoomInSite("some-other-location", ["room-a", "room-b"])).toBeNull();
  });

  it("is the room id when the party is in one of this site's rooms", () => {
    expect(partyRoomInSite("room-b", ["room-a", "room-b"])).toBe("room-b");
  });
});

describe("reachableRoomIds", () => {
  it("always includes the starting room, even with no doors at all", () => {
    expect(reachableRoomIds("room-a", [])).toEqual(new Set(["room-a"]));
  });

  it("reaches a room across an unlocked bidirectional door, from either side", () => {
    const doors = [door({ from_location_id: "room-a", to_location_id: "room-b", leads_out: false })];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a", "room-b"]));
    expect(reachableRoomIds("room-b", doors)).toEqual(new Set(["room-a", "room-b"]));
  });

  it("does not cross a starts_locked door", () => {
    const doors = [door({ starts_locked: true })];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a"]));
  });

  it("a locked door blocks both directions, not just the authored one", () => {
    const doors = [door({ from_location_id: "room-a", to_location_id: "room-b", leads_out: false, starts_locked: true })];
    expect(reachableRoomIds("room-b", doors)).toEqual(new Set(["room-b"]));
  });

  it("a door that leads to untraced space takes the party nowhere", () => {
    const doors = [door({ to_location_id: null, leads_out: false })];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a"]));
  });

  it("a one-way door only reaches forward", () => {
    const doors = [door({ from_location_id: "room-a", to_location_id: "room-b", leads_out: false, is_one_way: true })];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a", "room-b"]));
    expect(reachableRoomIds("room-b", doors)).toEqual(new Set(["room-b"]));
  });

  it("chains reachability across multiple rooms", () => {
    const doors = [
      door({ from_location_id: "room-a", to_location_id: "room-b", leads_out: false }),
      door({ from_location_id: "room-b", to_location_id: "room-c", leads_out: false }),
    ];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a", "room-b", "room-c"]));
  });

  it("a locked door part-way down a chain cuts off everything past it", () => {
    const doors = [
      door({ from_location_id: "room-a", to_location_id: "room-b", leads_out: false }),
      door({ from_location_id: "room-b", to_location_id: "room-c", leads_out: false, starts_locked: true }),
    ];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a", "room-b"]));
  });

  // #868: a live "unlocked" door fact reopens a route that `starts_locked`
  // alone would keep closed, without touching the authored flag itself.
  it("crosses a starts_locked door whose id is in unlockedDoorIds", () => {
    const doors = [door({ id: "door-x", starts_locked: true })];
    expect(reachableRoomIds("room-a", doors, new Set(["door-x"]))).toEqual(new Set(["room-a", "room-b"]));
  });

  it("still blocks a starts_locked door whose id is NOT in unlockedDoorIds", () => {
    const doors = [door({ id: "door-x", starts_locked: true })];
    expect(reachableRoomIds("room-a", doors, new Set(["some-other-door"]))).toEqual(new Set(["room-a"]));
  });

  it("an unlockedDoorIds entry for a door that was never locked changes nothing", () => {
    const doors = [door({ id: "door-x", starts_locked: false })];
    expect(reachableRoomIds("room-a", doors, new Set(["door-x"]))).toEqual(new Set(["room-a", "room-b"]));
  });

});

describe("siteReachability", () => {
  it("makes no claim before the party is in a room of the site", () => {
    expect(siteReachability(null, [door()])).toBeNull();
  });

  // A site with rooms and no ways out drawn used to answer "only the room
  // the party is in", which locked the party into the first room clicked.
  it("makes no claim when the site has no way out with a room on both sides", () => {
    expect(siteReachability("room-a", [])).toBeNull();
    expect(siteReachability("room-a", [door({ to_location_id: null, leads_out: false })])).toBeNull();
  });

  it("is the reachable set once the door graph says something", () => {
    expect(siteReachability("room-a", [door()])).toEqual(new Set(["room-a", "room-b"]));
  });

  it("still reports a room behind a locked door as out of reach", () => {
    const doors = [door({ id: "door-x", starts_locked: true })];
    expect(siteReachability("room-a", doors)).toEqual(new Set(["room-a"]));
    expect(siteReachability("room-a", doors, new Set(["door-x"]))).toEqual(new Set(["room-a", "room-b"]));
  });
});

describe("a way out (#1468)", () => {
  const out = (from: string, over: Partial<DoorEdge> = {}) =>
    door({ id: `out-${from}`, from_location_id: from, to_location_id: null, leads_out: true, ...over });

  it("joins two rooms through the street, without listing the street as a room", () => {
    expect(reachableRoomIds("room-a", [out("room-a"), out("room-b")])).toEqual(new Set(["room-a", "room-b"]));
  });

  it("is shut while locked", () => {
    expect(reachableRoomIds("room-a", [out("room-a"), out("room-b", { starts_locked: true })])).toEqual(new Set(["room-a"]));
  });

  it("goes out and not back in when one-way", () => {
    const doors = [out("room-a", { is_one_way: true }), out("room-b")];
    expect(reachableRoomIds("room-a", doors)).toEqual(new Set(["room-a", "room-b"]));
    expect(reachableRoomIds("room-b", doors)).toEqual(new Set(["room-b"]));
  });

  it("is a way the reachability can speak from", () => {
    expect(siteReachability("room-a", [out("room-a")])).toEqual(new Set(["room-a"]));
  });
});
