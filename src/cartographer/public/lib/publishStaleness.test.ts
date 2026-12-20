import { describe, it, expect } from "vitest";
import { structureFromSite, publishStaleness } from "./publishStaleness";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { DungeonMap } from "@/types/dungeonMap.types";
import { emptyLayers } from "@/types/dungeonMap.types";

function region(over: Partial<LocationMapRegion> = {}): LocationMapRegion {
  return {
    id: "r1",
    user_id: "u",
    site_location_id: "site",
    space_location_id: null,
    cells: [],
    label: null,
    sort_order: null,
    region_role: "space",
    zone_kind: null,
    zone_payload: {},
    derived_from: "dm",
    cell_signature: null,
    vertices: null,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

describe("structureFromSite", () => {
  it("builds one derived space per traced space-role region", () => {
    const structure = structureFromSite(
      [
        region({ id: "reg-1", cells: ["0,0", "1,0"], cell_signature: "sig-1" }),
        region({ id: "z1", region_role: "zone", zone_kind: "hazard", cells: ["2,2"] }),
        region({ id: "empty", cells: [] }),
      ],
      [],
    );
    expect(structure.spaces).toHaveLength(1);
    expect(structure.spaces[0].signature).toBe("sig-1");
    expect(structure.spaces[0].cells).toEqual(["0,0", "1,0"]);
  });

  it("derives a signature when the region never had a publish-written one", () => {
    const structure = structureFromSite(
      [region({ id: "reg-1", cells: ["0,0"], cell_signature: null })],
      [],
    );
    expect(structure.spaces[0].signature).toMatch(/^1:/);
  });

  it("keeps only doors with a line: a grid edge, or a wall id with its segment", () => {
    const structure = structureFromSite(
      [],
      [
        { edge_key: "0,0:N", segment: null },
        { edge_key: null, segment: null },
        {
          edge_key: "wall-id",
          segment: [
            [2, 2],
            [3, 3],
          ],
        },
        { edge_key: "wall-id-lost", segment: null },
      ],
    );
    expect(structure.ways.map((w) => w.edgeKey)).toEqual(["0,0:N", "wall-id"]);
    expect(structure.ways[0].segment).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(structure.ways[1].segment).toEqual([
      [2, 2],
      [3, 3],
    ]);
  });
});

describe("publishStaleness", () => {
  const before = { spaces: [], ways: [], stairs: [], links: [] };

  function map(over: Partial<DungeonMap> = {}): DungeonMap {
    return {
      id: "m1",
      user_id: "u",
      name: "map",
      description: null,
      layers: emptyLayers(),
      metadata: {},
      default_pack_id: null,
      darkness: "daylight",
      tags: [],
      notes: null,
      campaign_id: null,
      rev: 1,
      created_at: "",
      updated_at: "",
      ...over,
    };
  }

  it("is null with no source map", () => {
    expect(publishStaleness({ map_published_rev: 3 }, null, before)).toBeNull();
  });

  it("is null for a site that has never been published", () => {
    expect(publishStaleness({ map_published_rev: null }, map({ rev: 3 }), before)).toBeNull();
  });

  it("is null when the last publish already carries the map's rev", () => {
    expect(publishStaleness({ map_published_rev: 5 }, map({ rev: 5 }), before)).toBeNull();
  });

  it("reports how many revs behind when the drawing moved on", () => {
    const result = publishStaleness({ map_published_rev: 12 }, map({ rev: 14 }), before);
    expect(result?.behind).toBe(2);
    expect(result?.delta).toBeDefined();
  });

  it("counts an unroomed building as a new room, except on a map that only makes rooms on ask", () => {
    const floor = { "0,0": { floor: "stone" }, "1,0": { floor: "stone" } };
    const drawn = (roomsOnAsk: boolean) =>
      map({ rev: 4, layers: { ...emptyLayers(), floor, ...(roomsOnAsk && { roomsOnAsk: true as const }) } as unknown as DungeonMap["layers"] });
    expect(publishStaleness({ map_published_rev: 3 }, drawn(false), before)?.delta.newSpaces).toBe(1);
    expect(publishStaleness({ map_published_rev: 3 }, drawn(true), before)?.delta.newSpaces).toBe(0);
  });

  it("counts only the doors a rooms-on-ask publish would make (bug: every unpicked house's door counted)", () => {
    const stone = { floor: "stone" };
    // Two pairs of squares, each parted by a door; only the first square of the first pair is a room.
    const floor = { "0,0": stone, "1,0": stone, "5,0": stone, "6,0": stone };
    const door = (x: number) => ({ type: "doorClosed", a: [x, 1], b: [x, 0] });
    const walls = { "1,0:W": door(1), "6,0:W": door(6) };
    const atlas = structureFromSite([region({ cells: ["0,0"], space_location_id: "room" })], []);
    const drawn = (roomsOnAsk: boolean) =>
      map({ rev: 4, layers: { ...emptyLayers(), floor, walls, ...(roomsOnAsk && { roomsOnAsk: true as const }) } as unknown as DungeonMap["layers"] });
    expect(publishStaleness({ map_published_rev: 3 }, drawn(false), atlas)?.delta.newWays).toBe(2);
    expect(publishStaleness({ map_published_rev: 3 }, drawn(true), atlas)?.delta.newWays).toBe(1);
  });
});
