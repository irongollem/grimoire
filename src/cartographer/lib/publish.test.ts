import { describe, it, expect } from "vitest";
import { planPublish, matchSpace, jaccard, isCreatedRef, createdRefKey, roomNameKey } from "./publish";
import type { PublishInputs } from "./publish";
import { cellSignature } from "@/lib/map/cellSignature";
import type {
  DerivedLink,
  DerivedSpace,
  DerivedStair,
  DerivedStructure,
  DerivedWay,
} from "@/cartographer/public/lib/structure.types";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { LocationDoor } from "@/types/locationDoor.types";
import { isGridEdgeKey } from "@/types/locationDoor.types";
import { gridEdgeSegment } from "@/lib/map/edges";
import type { LocationPlacement } from "@/types/locationPlacement.types";
import type { CellKey } from "@/types/dungeonMap.types";
import type { LocationType } from "@/types/location.types";

function boundSpace(id: string, name: string, location_type: LocationType = "room") {
  return { id, name, location_type };
}

let idSeq = 0;
function nextId(prefix: string): string {
  idSeq++;
  return `${prefix}-${idSeq}`;
}

function makeSpace(overrides: Partial<DerivedSpace> = {}): DerivedSpace {
  const cells: CellKey[] = overrides.cells ?? ["0,0", "0,1", "1,0", "1,1"];
  return {
    key: `s:${cells[0]}`,
    cells,
    signature: cellSignature(cells),
    outline: [[0, 0], [1, 0], [1, 1]],
    name: null,
    nameSource: null,
    ...overrides,
  };
}

function makeRegion(overrides: Partial<LocationMapRegion> = {}): LocationMapRegion {
  const cells: CellKey[] = overrides.cells ?? ["0,0", "0,1", "1,0", "1,1"];
  return {
    id: nextId("region"),
    user_id: "user-1",
    site_location_id: "site-1",
    space_location_id: nextId("space"),
    cells,
    label: null,
    sort_order: null,
    region_role: "space",
    zone_kind: null,
    zone_payload: {},
    derived_from: "floodfill",
    cell_signature: cellSignature(cells),
    vertices: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeDoor(overrides: Partial<LocationDoor> = {}): LocationDoor {
  return {
    id: nextId("door"),
    user_id: "user-1",
    from_location_id: "room-a",
    to_location_id: "room-b", leads_out: false,
    label: "",
    is_one_way: false,
    starts_locked: false,
    lock_note: null,
    is_secret: false,
    sort_order: null,
    door_kind: "door",
    edge_key: "0,1:N",
    segment: null,
    derived_from: "publish",
    dungeon_feature_id: null,
    library_dungeon_feature_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makePlacement(overrides: Partial<LocationPlacement> = {}): LocationPlacement {
  return {
    id: nextId("placement"),
    user_id: "user-1",
    location_id: "room-a",
    trap_id: null,
    dungeon_feature_id: null,
    roll_table_id: null,
    loot_table_id: null,
    library_trap_id: null,
    library_dungeon_feature_id: null,
    notice_board_id: null,
    note: null,
    sort_order: null,
    source_cell_key: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeLink(overrides: Partial<DerivedLink> = {}): DerivedLink {
  return {
    cellKey: "5,5",
    spaceKey: null,
    metadata: {},
    ...overrides,
  };
}

function makeWay(overrides: Partial<DerivedWay> = {}): DerivedWay {
  const edgeKey = overrides.edgeKey ?? "0,1:N";
  return {
    edgeKey,
    // A grid key implies its line; any other key (a wall id) gets an arbitrary one unless the test names it.
    segment: isGridEdgeKey(edgeKey)
      ? gridEdgeSegment(edgeKey)
      : [
          [0, 0],
          [1, 0],
        ],
    kind: "door",
    fromKey: "s:from",
    toKey: "s:to",
    ...overrides,
  };
}

function makeStair(overrides: Partial<DerivedStair> = {}): DerivedStair {
  return {
    cellKey: "9,9",
    direction: "down",
    spaceKey: "s:from",
    ...overrides,
  };
}

function makeDerived(overrides: Partial<DerivedStructure> = {}): DerivedStructure {
  return {
    spaces: [],
    ways: [],
    stairs: [],
    links: [],
    ...overrides,
  };
}

function makeInput(overrides: Partial<PublishInputs> = {}): PublishInputs {
  return {
    siteId: "site-1",
    derived: makeDerived(),
    spaces: [],
    regions: [],
    doors: [],
    placements: [],
    ...overrides,
  };
}

// ── jaccard ──────────────────────────────────────────────────────────────

describe("jaccard", () => {
  it("is 1 for two empty sets — neither agreement nor disagreement", () => {
    expect(jaccard([], [])).toBe(1);
  });

  it("is 0 when one set is empty and the other is not", () => {
    expect(jaccard([], ["0,0"])).toBe(0);
    expect(jaccard(["0,0"], [])).toBe(0);
  });

  it("is 1 for identical sets", () => {
    expect(jaccard(["0,0", "0,1"], ["0,1", "0,0"])).toBe(1);
  });

  it("computes intersection over union for partial overlap", () => {
    // {a,b} vs {b,c} -> intersection 1, union 3
    expect(jaccard(["0,0", "0,1"], ["0,1", "0,2"])).toBeCloseTo(1 / 3);
  });
});

// ── matchSpace ───────────────────────────────────────────────────────────

describe("matchSpace", () => {
  it("matches by identical signature even when a different candidate overlaps more", () => {
    const cells: CellKey[] = ["0,0", "0,1", "1,0", "1,1"];
    const space = makeSpace({ cells });
    const exact = makeRegion({ cells, cell_signature: cellSignature(cells) });
    const overlapping = makeRegion({ cells: ["0,0", "0,1", "1,0"], cell_signature: "stale" });
    const result = matchSpace(space, [overlapping, exact], new Map());
    expect(result?.by).toBe("signature");
    expect(result?.region).toBe(exact);
  });

  it("picks the best-overlapping candidate, not merely the first one above threshold", () => {
    const space = makeSpace({ cells: ["0,0", "0,1", "1,0", "1,1", "2,0"] });
    const weak = makeRegion({ cells: ["0,0", "0,1", "1,0"], cell_signature: "weak" }); // 3/6 = 0.5
    const strong = makeRegion({ cells: ["0,0", "0,1", "1,0", "1,1"], cell_signature: "strong" }); // 4/5 = 0.8
    for (const candidates of [[weak, strong], [strong, weak]]) {
      const result = matchSpace(space, candidates, new Map());
      expect(result?.by).toBe("overlap");
      expect(result?.region).toBe(strong);
    }
  });

  it("matches at exactly half overlap, and not below it", () => {
    const space = makeSpace({ cells: ["0,0", "0,1", "1,0", "1,1"] });
    const half = makeRegion({ cells: ["0,0", "0,1"], cell_signature: "half" }); // 2/4 = 0.5
    expect(matchSpace(space, [half], new Map())?.by).toBe("overlap");
    const fewer = makeRegion({ cells: ["0,0", "0,1", "5,5"], cell_signature: "few" }); // 2/5 = 0.4
    expect(matchSpace(space, [fewer], new Map())).toBeNull();
  });

  it("falls back to an exact name match when overlap is below threshold", () => {
    const space = makeSpace({ cells: ["8,8", "8,9"], name: "Ossuary" });
    const region = makeRegion({ cells: ["0,0", "0,1"], cell_signature: "no-match", space_location_id: "room-oss" });
    const names = new Map([["room-oss", "Ossuary"]]);
    const result = matchSpace(space, [region], names);
    expect(result?.by).toBe("name");
    expect(result?.region).toBe(region);
  });

  it("returns null when nothing matches by signature, overlap or name", () => {
    const space = makeSpace({ cells: ["8,8", "8,9"], name: "Ossuary" });
    const region = makeRegion({ cells: ["0,0", "0,1"], cell_signature: "no-match", space_location_id: "room-x" });
    const names = new Map([["room-x", "Some Other Room"]]);
    expect(matchSpace(space, [region], names)).toBeNull();
  });

  it("ignores unbound and zone-role regions as candidates", () => {
    const cells: CellKey[] = ["4,4", "4,5"];
    const space = makeSpace({ cells });
    const unbound = makeRegion({ cells, cell_signature: cellSignature(cells), space_location_id: null });
    const zoneRegion = makeRegion({
      cells,
      cell_signature: cellSignature(cells),
      region_role: "zone",
      zone_kind: "hazard",
      space_location_id: null,
    });
    expect(matchSpace(space, [unbound, zoneRegion], new Map())).toBeNull();
  });
});

// ── isCreatedRef / createdRefKey ─────────────────────────────────────────

describe("isCreatedRef / createdRefKey", () => {
  it("round-trips a created placeholder id", () => {
    const id = "created:s:0,0";
    expect(isCreatedRef(id)).toBe(true);
    expect(createdRefKey(id)).toBe("s:0,0");
  });

  it("is false for a real id", () => {
    expect(isCreatedRef("room-abc-123")).toBe(false);
  });
});

// ── planPublish: spaces ──────────────────────────────────────────────────

describe("planPublish — spaces", () => {
  it("skips a space whose matched region has the identical signature", () => {
    const cells: CellKey[] = ["0,0", "0,1"];
    const space = makeSpace({ cells });
    const region = makeRegion({ cells, cell_signature: cellSignature(cells) });
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [space] }), regions: [region] }));
    expect(plan.spaces).toEqual([{ kind: "skip", space, region }]);
  });

  it("updates a floodfill-derived region whose shape changed", () => {
    const space = makeSpace({ cells: ["0,0", "0,1", "1,0", "1,1", "2,0"] }); // 5 cells
    const region = makeRegion({ cells: ["0,0", "0,1", "1,0", "1,1"], derived_from: "floodfill" }); // 4 cells, overlap 0.8
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [space] }), regions: [region] }));
    expect(plan.spaces).toEqual([
      { kind: "update", space, region, before: 4, after: 5, reason: "shape" },
    ]);
  });

  it("holds a dm-edited region back instead of updating it", () => {
    const space = makeSpace({ cells: ["0,0", "0,1", "1,0", "1,1", "2,0"] });
    const region = makeRegion({ cells: ["0,0", "0,1", "1,0", "1,1"], derived_from: "dm" });
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [space] }), regions: [region] }));
    expect(plan.spaces).toEqual([{ kind: "held", space, region, reason: "dm-edited" }]);
  });

  it("proposes the annotation's text as the name for a new space", () => {
    const space = makeSpace({ cells: ["9,9"], name: "Abbot's Cell", nameSource: "annotation" });
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [space] }) }));
    expect(plan.spaces).toEqual([{ kind: "create", space, proposedName: "Abbot's Cell" }]);
  });

  it("numbers unnamed new spaces in canonical cell order", () => {
    const far = makeSpace({ cells: ["9,9"], key: "s:9,9" });
    const near = makeSpace({ cells: ["0,0"], key: "s:0,0" });
    // Passed in reverse order on purpose — the plan must still number by cell order.
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [far, near] }) }));
    expect(plan.spaces).toEqual([
      { kind: "create", space: near, proposedName: "Region 1" },
      { kind: "create", space: far, proposedName: "Region 2" },
    ]);
  });

  it("orphans a bound region no derived space matches any more", () => {
    const region = makeRegion({ cells: ["7,7"], label: "Vanished Room" });
    const plan = planPublish(makeInput({ regions: [region] }));
    expect(plan.spaces).toEqual([{ kind: "orphan", region }]);
  });

  // #1197: on a map that is a picture with only walls drawn over it, rooms are assigned by hand and the drawing
  // derives none. The first publish of its walls orphaned (emptied) every one of them.
  it("leaves a room the DM made by hand alone when the drawing derives no room there", () => {
    const assigned = makeRegion({ cells: ["7,7"], label: "Assigned", derived_from: "dm", cell_signature: null });
    const plan = planPublish(makeInput({ regions: [assigned] }));
    expect(plan.spaces).toEqual([]);
  });

  it("matches a reshaped space by its bound room's name when overlap falls short", () => {
    const region = makeRegion({ cells: ["0,0", "0,1"], space_location_id: "room-ossuary", derived_from: "floodfill" });
    // Cells barely overlap (1 of 4 shared -> jaccard 0.2), so only the name ties them together.
    const space = makeSpace({ cells: ["0,1", "5,5", "5,6", "5,7"], name: "Ossuary" });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [space] }),
        regions: [region],
        spaces: [boundSpace("room-ossuary", "Ossuary")],
      }),
    );
    expect(plan.spaces).toEqual([
      { kind: "update", space, region, before: 2, after: 4, reason: "shape" },
    ]);
  });
});

describe("planPublish — rooms written before the drawing", () => {
  it("binds a labelled space to an existing room that has no region yet", () => {
    const space = makeSpace({ cells: ["3,3", "3,4"], name: "Library", nameSource: "annotation" });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [space] }), spaces: [boundSpace("room-lib", "The Library")] }),
    );
    expect(plan.spaces).toEqual([{ kind: "bind", space, spaceId: "room-lib" }]);
    expect(plan.summary.boundRooms).toBe(1);
    expect(plan.summary.newRooms).toBe(0);
  });

  it("routes a way into the bound room by its real id, not a placeholder", () => {
    const a = makeSpace({ key: "s:0,0", cells: ["0,0"], name: "Workshop" });
    const b = makeSpace({ key: "s:0,1", cells: ["0,1"], name: "Library" });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [a, b], ways: [makeWay({ fromKey: "s:0,0", toKey: "s:0,1", edgeKey: "0,1:N" })] }),
        spaces: [boundSpace("room-lib", "The Library")],
      }),
    );
    const created = plan.ways.find((w) => w.kind === "create");
    expect(created).toMatchObject({ toSpaceId: "room-lib" });
    expect(created && "fromSpaceId" in created && isCreatedRef(created.fromSpaceId)).toBe(true);
  });

  it("never binds a room that already has a region, and binds each room once", () => {
    const region = makeRegion({ cells: ["9,9"], space_location_id: "room-vault" });
    const first = makeSpace({ key: "s:0,0", cells: ["0,0"], name: "Vault" });
    const second = makeSpace({ key: "s:5,5", cells: ["5,5"], name: "The Parlour" });
    const third = makeSpace({ key: "s:7,7", cells: ["7,7"], name: "parlour" });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [first, second, third] }),
        regions: [region],
        spaces: [boundSpace("room-vault", "The Vault"), boundSpace("room-parlour", "Parlour")],
      }),
    );
    // "Vault" reaches the bound room through the region ladder's name rung, not a second region.
    expect(plan.spaces.find((c) => c.kind !== "orphan" && c.space === first)?.kind).toBe("update");
    expect(plan.spaces.filter((c) => c.kind === "bind")).toEqual([{ kind: "bind", space: second, spaceId: "room-parlour" }]);
    expect(plan.spaces.find((c) => c.kind === "create")).toMatchObject({ space: third, proposedName: "parlour" });
  });

  it("does not bind a room that already owns a region to a second space of the same name", () => {
    const region = makeRegion({ cells: ["0,0"], space_location_id: "room-vault" });
    const matched = makeSpace({ key: "s:0,0", cells: ["0,0"], name: "Vault", signature: region.cell_signature! });
    const twin = makeSpace({ key: "s:5,5", cells: ["5,5"], name: "The Vault" });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [matched, twin] }),
        regions: [region],
        spaces: [boundSpace("room-vault", "The Vault")],
      }),
    );
    expect(plan.spaces.find((c) => c.kind !== "orphan" && c.space === twin)?.kind).toBe("create");
  });

  it("leaves an unlabelled space to be created", () => {
    const space = makeSpace({ cells: ["2,2"] });
    const plan = planPublish(makeInput({ derived: makeDerived({ spaces: [space] }), spaces: [boundSpace("room-x", "Region 1")] }));
    expect(plan.spaces[0]?.kind).toBe("create");
  });
});

describe("roomNameKey", () => {
  it("ignores case, spacing and a leading article", () => {
    expect(roomNameKey("The  Working Kitchen ")).toBe(roomNameKey("working kitchen"));
    expect(roomNameKey("Theatre")).toBe("theatre");
  });
});

// ── planPublish: ways ────────────────────────────────────────────────────

describe("planPublish — ways", () => {
  it("creates a way with endpoints resolved through matched/created spaces", () => {
    const fromSpace = makeSpace({ key: "s:from", cells: ["0,0"] }); // unmatched -> created
    const toRegion = makeRegion({ cells: ["5,5"] });
    const toSpace = makeSpace({ key: "s:to", cells: toRegion.cells, signature: toRegion.cell_signature! });
    const way = makeWay({ edgeKey: "0,1:N", fromKey: "s:from", toKey: "s:to" });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [fromSpace, toSpace], ways: [way] }), regions: [toRegion] }),
    );
    expect(plan.ways).toEqual([
      { kind: "create", way, fromSpaceId: "created:s:from", toSpaceId: toRegion.space_location_id },
    ]);
  });

  it("skips a matched door with no DM authoring", () => {
    const door = makeDoor({ edge_key: "0,1:N", door_kind: "door", label: "" });
    const way = makeWay({ edgeKey: "0,1:N", kind: "door" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.ways).toEqual([{ kind: "skip", way, door }]);
  });

  it.each([
    ["starts_locked", { starts_locked: true }],
    ["is_secret", { is_secret: true }],
    ["a lock_note", { lock_note: "the brass key" }],
    ["a DM-authored label", { label: "iron grille" }],
  ] as const)("holds a way whose door has %s", (_what, authoring) => {
    const door = makeDoor({ edge_key: "0,1:N", ...authoring });
    const way = makeWay({ edgeKey: "0,1:N" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.ways).toEqual([{ kind: "held", way, door, reason: "dm-edited" }]);
  });

  it("updates a door_kind mismatch when the door carries no DM authoring — the drawing changed, not the DM", () => {
    const door = makeDoor({ edge_key: "0,1:N", door_kind: "stair" });
    const way = makeWay({ edgeKey: "0,1:N", kind: "door" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.ways).toEqual([{ kind: "update", way, door, before: "stair", after: "door" }]);
  });

  it("holds a door_kind mismatch instead of updating it when the door also carries DM authoring", () => {
    const door = makeDoor({ edge_key: "0,1:N", door_kind: "stair", label: "iron grille" });
    const way = makeWay({ edgeKey: "0,1:N", kind: "door" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.ways).toEqual([{ kind: "held", way, door, reason: "dm-edited" }]);
  });

  it("holds a door placed by the DM tool (#884: derived_from 'dm') even with no other authoring", () => {
    const door = makeDoor({ edge_key: "0,1:N", door_kind: "door", label: "", derived_from: "dm" });
    const way = makeWay({ edgeKey: "0,1:N", kind: "arch" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.ways).toEqual([{ kind: "held", way, door, reason: "dm-edited" }]);
  });

  it("leaves a stair unresolved with no chosen target", () => {
    const stair = makeStair({ cellKey: "9,9", spaceKey: "s:from" });
    const plan = planPublish(makeInput({ derived: makeDerived({ stairs: [stair] }) }));
    expect(plan.ways).toEqual([{ kind: "unresolved-stair", stair }]);
  });

  it("a stair on a cell no space claims is always unresolved, even with a target given", () => {
    const stair = makeStair({ cellKey: "9,9", spaceKey: null });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ stairs: [stair] }), stairTargets: { "9,9": "room-b" } }),
    );
    expect(plan.ways).toEqual([{ kind: "unresolved-stair", stair }]);
  });

  it("creates a stair once the DM has picked a target", () => {
    const stair = makeStair({ cellKey: "9,9", spaceKey: "s:from" });
    const fromSpace = makeSpace({ key: "s:from", cells: ["0,0"] });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [fromSpace], stairs: [stair] }),
        stairTargets: { "9,9": "level-2" },
      }),
    );
    expect(plan.ways).toEqual([
      { kind: "create-stair", stair, fromSpaceId: "created:s:from", toSpaceId: "level-2" },
    ]);
  });
});

// ── planPublish: placements ──────────────────────────────────────────────

// A way with no painted floor either side (a picture with walls over it): its rooms come from the site's own regions.
// Way "0,1:N" lies on the line [[0,1],[1,1]], d = (1,0), so n = (-dy,dx) = (0,1). The `+` side (from) is 0.5 south, in cell
// (0,1); the `-` side (to) is 0.5 north, in cell (0,0).
describe("planPublish: ways with no painted floor", () => {
  const floorless = () => makeWay({ edgeKey: "0,1:N", fromKey: null, toKey: null });
  const south = (over: Partial<LocationMapRegion> = {}) => makeRegion({ cells: ["0,1"], space_location_id: "room-south", ...over });
  const north = (over: Partial<LocationMapRegion> = {}) => makeRegion({ cells: ["0,0"], space_location_id: "room-north", ...over });
  const plan = (regions: LocationMapRegion[], doors: LocationDoor[] = []) =>
    planPublish(makeInput({ derived: makeDerived({ ways: [floorless()] }), regions, doors }));

  it("joins the two bound rooms either side, the + side first", () => {
    expect(plan([north(), south()]).ways).toEqual([
      { kind: "create", way: floorless(), fromSpaceId: "room-south", toSpaceId: "room-north" },
    ]);
  });

  it("with one bound room beside it, creates a door that leads nowhere yet", () => {
    expect(plan([south()]).ways).toEqual([{ kind: "create", way: floorless(), fromSpaceId: "room-south", toSpaceId: null }]);
    expect(plan([north()]).ways).toEqual([{ kind: "create", way: floorless(), fromSpaceId: "room-north", toSpaceId: null }]);
  });

  it("with no room beside it, plans nothing to write and counts it apart from the creates", () => {
    const result = plan([]);
    expect(result.ways).toEqual([{ kind: "no-room", way: floorless() }]);
    expect(result.summary.noRoomWays).toBe(1);
    expect(result.summary.newDoors).toBe(0);
  });

  it("a region the DM has not bound to a place yet is no room", () => {
    expect(plan([south({ space_location_id: null })]).ways).toEqual([{ kind: "no-room", way: floorless() }]);
  });

  it("a way that matches an existing door is held, updated or skipped as before, rooms or none", () => {
    const skipDoor = makeDoor({ edge_key: "0,1:N", door_kind: "door" });
    expect(plan([], [skipDoor]).ways).toEqual([{ kind: "skip", way: floorless(), door: skipDoor }]);
    const updateDoor = makeDoor({ edge_key: "0,1:N", door_kind: "arch" });
    expect(plan([], [updateDoor]).ways).toEqual([
      { kind: "update", way: floorless(), door: updateDoor, before: "arch", after: "door" },
    ]);
    const heldDoor = makeDoor({ edge_key: "0,1:N", label: "iron grille" });
    expect(plan([north(), south()], [heldDoor]).ways).toEqual([
      { kind: "held", way: floorless(), door: heldDoor, reason: "dm-edited" },
    ]);
  });

  it("a way with space keys ignores the site's regions and refers to the spaces the drawing derived", () => {
    const way = makeWay({ edgeKey: "0,1:N", fromKey: "s:from", toKey: "s:to" });
    const result = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [makeSpace({ key: "s:from" }), makeSpace({ key: "s:to", cells: ["5,5"] })], ways: [way] }),
        regions: [north(), south()],
      }),
    );
    expect(result.ways).toEqual([{ kind: "create", way, fromSpaceId: "created:s:from", toSpaceId: "created:s:to" }]);
  });

  it("orders ways by the middle of their line, so a wall id sorts among grid edges", () => {
    // Middles: "zzz" (2.5, 0.5), "5,3:N" (5.5, 3). Key text would put "5,3:N" first.
    const zzz = makeWay({ edgeKey: "zzz", segment: [[2, 0], [3, 1]], fromKey: null, toKey: null });
    const grid = makeWay({ edgeKey: "5,3:N", fromKey: null, toKey: null });
    const result = planPublish(makeInput({ derived: makeDerived({ ways: [grid, zzz] }) }));
    expect(result.ways.map((c) => (c.kind === "no-room" ? c.way.edgeKey : "?"))).toEqual(["zzz", "5,3:N"]);
  });
});

describe("planPublish — placements", () => {
  it("keeps a placement whose cell is still in the same room", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const placement = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: "3,3" });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [spaceA] }), regions: [roomA], placements: [placement] }),
    );
    expect(plan.placements).toEqual([{ kind: "keep", placement }]);
  });

  it("reanchors a placement whose cell now belongs to a different room", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const roomB = makeRegion({ cells: ["9,9"], space_location_id: "room-B" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const spaceB = makeSpace({ key: "s:b", cells: ["9,9"], signature: roomB.cell_signature! });
    const placement = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: "9,9" });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [spaceA, spaceB] }),
        regions: [roomA, roomB],
        placements: [placement],
      }),
    );
    expect(plan.placements).toEqual([
      { kind: "reanchor", placement, spaceRef: { kind: "existing", spaceId: "room-B" } },
    ]);
  });

  it("marks a placement lost-room when its cell is in no space at all", () => {
    const placement = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: "7,7" });
    const plan = planPublish(makeInput({ placements: [placement] }));
    expect(plan.placements).toEqual([{ kind: "lost-room", placement }]);
  });

  it("keeps a placement the site itself holds, though its cell is in no room (bug: prepared again every publish)", () => {
    const placement = makePlacement({ trap_id: "trap-1", location_id: "site-1", source_cell_key: "7,7" });
    const link = makeLink({ cellKey: "7,7", spaceKey: null, metadata: { trap_id: "trap-1" } });
    const plan = planPublish(makeInput({ siteId: "site-1", derived: makeDerived({ links: [link] }), placements: [placement] }));
    expect(plan.placements).toEqual([{ kind: "keep", placement }]);
  });

  it("creates a placement for a trap link with no existing placement anywhere in the site", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { trap_id: "trap-99" } });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [spaceA], links: [link] }), regions: [roomA] }),
    );
    expect(plan.placements).toEqual([
      { kind: "create", link, target: { kind: "trap", id: "trap-99" }, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);
  });

  it("creates a placement for a library trap link, and a republish of it is a no-op", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { trap_id: "grimoire_hidden_pit" } });
    const derived = makeDerived({ spaces: [spaceA], links: [link] });
    const first = planPublish(makeInput({ derived, regions: [roomA] }));
    expect(first.placements).toEqual([
      { kind: "create", link, target: { kind: "trap", id: "grimoire_hidden_pit" }, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);

    const placement = makePlacement({ library_trap_id: "grimoire_hidden_pit", location_id: "room-A", source_cell_key: "3,3" });
    const again = planPublish(makeInput({ derived, regions: [roomA], placements: [placement] }));
    expect(again.placements).toEqual([{ kind: "keep", placement }]);
  });

  it("re-pointing a cell from an own trap to a library trap creates the new placement and keeps the old one", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { trap_id: "grimoire_hidden_pit" } });
    const old = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: "3,3" });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [spaceA], links: [link] }), regions: [roomA], placements: [old] }),
    );
    expect(plan.placements).toEqual([
      { kind: "keep", placement: old },
      { kind: "create", link, target: { kind: "trap", id: "grimoire_hidden_pit" }, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);
  });

  it("always keeps roll-table and loot-table placements — they never rode a cell", () => {
    const placement = makePlacement({ loot_table_id: "loot-1", location_id: "room-A", source_cell_key: null });
    const plan = planPublish(makeInput({ placements: [placement] }));
    expect(plan.placements).toEqual([{ kind: "keep", placement }]);
  });

  it("reanchors (not merely keeps) a room-level placement once a link supplies its cell", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const placement = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: null });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { trap_id: "trap-1" } });
    const plan = planPublish(
      makeInput({
        derived: makeDerived({ spaces: [spaceA], links: [link] }),
        regions: [roomA],
        placements: [placement],
      }),
    );
    expect(plan.placements).toEqual([
      { kind: "reanchor", placement, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);
  });

  it("reanchors a room-level feature placement once a feature link supplies its cell", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const placement = makePlacement({ dungeon_feature_id: "feature-1", location_id: "room-A", source_cell_key: null });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { feature_id: "feature-1" } });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [spaceA], links: [link] }), regions: [roomA], placements: [placement] }),
    );
    expect(plan.placements).toEqual([
      { kind: "reanchor", placement, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);
  });

  it("lists placements with no cell after those with one", () => {
    const table = makePlacement({ loot_table_id: "loot-1", location_id: "room-A", source_cell_key: null });
    const trapAt = makePlacement({ trap_id: "t1", location_id: "room-A", source_cell_key: "1,1" });
    for (const placements of [[table, trapAt], [trapAt, table]]) {
      const plan = planPublish(makeInput({ placements }));
      expect(plan.placements.map((c) => (c as { placement: LocationPlacement }).placement)).toEqual([trapAt, table]);
    }
  });

  it("reports an encounter link as a note, with a null spaceRef when it sits on no space", () => {
    const link = makeLink({ cellKey: "6,6", spaceKey: null, metadata: { encounter_id: "enc-1" } });
    const plan = planPublish(makeInput({ derived: makeDerived({ links: [link] }) }));
    expect(plan.placements).toEqual([{ kind: "note", link, spaceRef: null }]);
  });

  it("reports a note link with its resolved room when it does sit on a space", () => {
    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const link = makeLink({ cellKey: "3,3", spaceKey: "s:a", metadata: { note_id: "note-1" } });
    const plan = planPublish(
      makeInput({ derived: makeDerived({ spaces: [spaceA], links: [link] }), regions: [roomA] }),
    );
    expect(plan.placements).toEqual([
      { kind: "note", link, spaceRef: { kind: "existing", spaceId: "room-A" } },
    ]);
  });

  it("orders placement changes by cell key", () => {
    const p5 = makePlacement({ trap_id: "t5", location_id: "room-A", source_cell_key: "5,5" });
    const p1 = makePlacement({ trap_id: "t1", location_id: "room-A", source_cell_key: "1,1" });
    const p3 = makePlacement({ trap_id: "t3", location_id: "room-A", source_cell_key: "3,3" });
    const plan = planPublish(makeInput({ placements: [p5, p1, p3] }));
    // None of these cells belong to any derived space, so all are lost-room —
    // the point here is purely the ordering, not the individual kind.
    expect(plan.placements.map((c) => (c as { placement: LocationPlacement }).placement.source_cell_key)).toEqual([
      "1,1",
      "3,3",
      "5,5",
    ]);
  });
});

// ── planPublish: summary ─────────────────────────────────────────────────

describe("planPublish — summary", () => {
  it("derives every count from the underlying arrays", () => {
    const createSpace = makeSpace({ key: "s:new", cells: ["0,0"] });
    const updateRegion = makeRegion({ cells: ["4,4", "4,5"], derived_from: "floodfill" });
    const updateSpace = makeSpace({ key: "s:upd", cells: ["4,4", "4,5", "4,6"] });
    const heldRegion = makeRegion({ cells: ["6,6", "6,7"], derived_from: "dm" });
    const heldSpace = makeSpace({ key: "s:held", cells: ["6,6", "6,7", "6,8"] });
    const orphanRegion = makeRegion({ cells: ["8,8"], label: "Gone" });

    const newDoorWay = makeWay({ edgeKey: "0,1:N", fromKey: "s:new", toKey: "s:upd" });
    const heldDoor = makeDoor({ edge_key: "2,3:W", starts_locked: true });
    const heldWay = makeWay({ edgeKey: "2,3:W", fromKey: "s:upd", toKey: "s:held" });

    const roomA = makeRegion({ cells: ["3,3"], space_location_id: "room-A" });
    const roomB = makeRegion({ cells: ["9,9"], space_location_id: "room-B" });
    const spaceA = makeSpace({ key: "s:a", cells: ["3,3"], signature: roomA.cell_signature! });
    const spaceB = makeSpace({ key: "s:b", cells: ["9,9"], signature: roomB.cell_signature! });
    const movedPlacement = makePlacement({ trap_id: "trap-1", location_id: "room-A", source_cell_key: "9,9" });

    const plan = planPublish(
      makeInput({
        derived: makeDerived({
          spaces: [createSpace, updateSpace, heldSpace, spaceA, spaceB],
          ways: [newDoorWay, heldWay],
        }),
        regions: [updateRegion, heldRegion, orphanRegion, roomA, roomB],
        doors: [heldDoor],
        placements: [movedPlacement],
      }),
    );

    expect(plan.summary).toEqual({
      newRooms: 1,
      boundRooms: 0,
      regionUpdates: 1,
      newDoors: 1,
      doorUpdates: 0,
      heldSpaces: 1,
      heldWays: 1,
      noRoomWays: 0,
      orphans: 1,
      reanchored: 1,
    });
  });

  it("counts an un-authored door_kind mismatch as a door update, not a held way", () => {
    const door = makeDoor({ edge_key: "0,1:N", door_kind: "stair" });
    const way = makeWay({ edgeKey: "0,1:N", kind: "door" });
    const plan = planPublish(makeInput({ derived: makeDerived({ ways: [way] }), doors: [door] }));
    expect(plan.summary.doorUpdates).toBe(1);
    expect(plan.summary.heldWays).toBe(0);
  });
});

// ── Rooms on ask: a map cut from a town makes no room of an unpicked building ──

describe("planPublish with roomsOnAsk", () => {
  const picked = makeSpace({ key: "s:picked", cells: ["0,0"], signature: "picked" });
  const plain = makeSpace({ key: "s:plain", cells: ["5,5"], signature: "plain" });
  const other = makeSpace({ key: "s:other", cells: ["8,8"], signature: "other" });
  const region = makeRegion({ cells: ["0,0"], cell_signature: "picked", space_location_id: "room-picked" });

  function cut(derived: Partial<DerivedStructure>, over: Partial<PublishInputs> = {}) {
    return planPublish(
      makeInput({
        derived: makeDerived({ spaces: [picked, plain, other], ...derived }),
        regions: [region],
        roomsOnAsk: true,
        ...over,
      }),
    );
  }

  it("a door from a picked room with nothing beyond it leads out, on a cut only (#1468)", () => {
    const ways = [makeWay({ edgeKey: "0,1:N", fromKey: "s:picked", toKey: "s:plain" })];
    expect(cut({ ways }).ways).toEqual([expect.objectContaining({ toSpaceId: null, leadsOut: true })]);
    expect(cut({ ways }, { roomsOnAsk: false }).ways[0]).not.toHaveProperty("leadsOut");
  });

  it("proposes no room for an unmatched space, and still binds one by name", () => {
    const named = { ...plain, name: "Smithy" };
    const plan = cut({ spaces: [picked, named, other] }, { spaces: [{ id: "room-smithy", name: "The Smithy", location_type: "room" }] });
    expect(plan.spaces.map((c) => c.kind)).toEqual(["skip", "bind"]);
  });

  it("a way with one roomed end is a door from that room to nowhere, whichever side it was drawn on", () => {
    const plan = cut({
      ways: [
        makeWay({ edgeKey: "0,1:N", fromKey: "s:picked", toKey: "s:plain" }),
        makeWay({ edgeKey: "0,2:N", fromKey: "s:plain", toKey: "s:picked" }),
      ],
    });
    expect(plan.ways).toEqual([
      expect.objectContaining({ kind: "create", fromSpaceId: "room-picked", toSpaceId: null }),
      expect.objectContaining({ kind: "create", fromSpaceId: "room-picked", toSpaceId: null }),
    ]);
  });

  it("a way between two unroomed spaces, drawn floor or not, is not mentioned at all", () => {
    const plan = cut({
      ways: [
        makeWay({ edgeKey: "0,1:N", fromKey: "s:plain", toKey: "s:other" }),
        makeWay({ edgeKey: "20,20:N", fromKey: "s:plain", toKey: null }),
      ],
    });
    expect(plan.ways).toEqual([]);
  });

  it.each([
    ["an unroomed space", "s:plain"],
    ["no space at all", null],
  ])("leaves out a stair in %s (bug: a \"Pick a target\" that can write nothing)", (_, spaceKey) => {
    const plan = cut({ stairs: [makeStair({ spaceKey })] });
    expect(plan.ways).toEqual([]);
  });

  it("an unroomed space's placements, moves and notes resolve to the site", () => {
    const moved = makePlacement({ trap_id: "trap-moved", location_id: "room-picked", source_cell_key: "5,5" });
    const plan = cut(
      {
        links: [
          makeLink({ cellKey: "5,5", spaceKey: "s:plain", metadata: { trap_id: "trap-new" } }),
          makeLink({ cellKey: "8,8", spaceKey: "s:other", metadata: { note_id: "note-1" } }),
        ],
      },
      { placements: [moved] },
    );
    const site = { kind: "existing", spaceId: "site-1" };
    expect(plan.placements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "create", spaceRef: site }),
        expect.objectContaining({ kind: "reanchor", spaceRef: site }),
        expect.objectContaining({ kind: "note", spaceRef: site }),
      ]),
    );
    expect(plan.placements).toHaveLength(3);
  });

  it("keeps a placement the site already holds, rather than preparing it twice or calling its room lost", () => {
    const inBuilding = makePlacement({ trap_id: "trap-1", location_id: "site-1", source_cell_key: "5,5" });
    const inStreet = makePlacement({ trap_id: "trap-2", location_id: "site-1", source_cell_key: "30,30" });
    const plan = cut(
      { links: [makeLink({ cellKey: "5,5", spaceKey: "s:plain", metadata: { trap_id: "trap-1" } })] },
      { placements: [inBuilding, inStreet] },
    );
    expect(plan.placements.map((c) => c.kind)).toEqual(["keep", "keep"]);
  });
});
