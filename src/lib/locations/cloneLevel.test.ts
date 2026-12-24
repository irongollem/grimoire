import { describe, it, expect } from "vitest";
import { planCloneLevel } from "./cloneLevel";
import type { Location } from "@/types/location.types";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { LocationDoor } from "@/types/locationDoor.types";

function loc(over: Partial<Location> = {}): Location {
  return {
    id: "id",
    user_id: "u",
    campaign_id: "camp",
    parent_id: null,
    name: "place",
    location_type: "dungeon",
    climate: null,
    terrain: null,
    description: null,
    notes: null,
    tags: [],
    image_url: null,
    map_url: null,
    map_pins: [],
    is_map_shared: false,
    audience: "nobody", audience_members: [],
    player_summary: null,
    is_description_shared: false,
    is_npcs_shared: false,
    is_inventory_shared: false,
    npc_owner_id: null,
    related_location_ids: [],
    source_map_id: null,
    book_nook_id: null,
    is_battle_map: false,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_stand_live_url: null,
    map_layer_calibration: null,
    map_live: null,
    map_motion: null,
    map_scale: null,
    map_recipe: null,
    plan_size: null,
    era_start: null,
    era_end: null,
    audio_theme: null,
    sort_order: null,
    map_published_rev: null,
    is_level: false,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

function region(over: Partial<LocationMapRegion> = {}): LocationMapRegion {
  return {
    id: "reg",
    user_id: "u",
    site_location_id: "site",
    space_location_id: null,
    cells: ["0,0"],
    label: null,
    sort_order: null,
    region_role: "space",
    zone_kind: null,
    zone_payload: {},
    derived_from: "dm",
    cell_signature: "sig",
    vertices: null,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

function door(over: Partial<LocationDoor> = {}): LocationDoor {
  return {
    id: "door",
    user_id: "u",
    from_location_id: "room-1",
    to_location_id: "room-2", leads_out: false,
    label: "",
    is_one_way: false,
    starts_locked: false,
    lock_note: null,
    is_secret: false,
    sort_order: null,
    door_kind: "door",
    edge_key: "0,0:N",
    segment: null,
    derived_from: "dm",
    dungeon_feature_id: "feature-1",
    library_dungeon_feature_id: null,
    created_at: "",
    updated_at: "",
    ...over,
  };
}

describe("planCloneLevel", () => {
  const site = loc({
    id: "site",
    name: "Undercroft",
    parent_id: "region-1",
    map_url: "/map.webp",
    source_map_id: "map-1",
    description: "A damp crypt beneath the chapel.",
    map_layer_url: "/drawing.webp",
    map_layer_calibration: { cells_per_image_width: 12, origin_x_pct: 0, origin_y_pct: 0 },
    plan_size: { cols: 12, rows: 8 },
  });
  const room1 = loc({ id: "room-1", name: "Nave", parent_id: "site", location_type: "room" });
  const room2 = loc({ id: "room-2", name: "Cell", parent_id: "site", location_type: "room" });

  it("names the copy and carries the floor plan fields", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.siteInsert.name).toBe("Undercroft (copy)");
    expect(plan.siteInsert.parent_id).toBe("region-1");
    expect(plan.siteInsert.map_url).toBe("/map.webp");
    expect(plan.siteInsert.source_map_id).toBe("map-1");
    expect(plan.siteInsert.map_published_rev).toBeUndefined();
  });

  // Bug caught: a cloned floor or room dropping its Names pin (#1449), so its people are named from the automatic pick instead of the culture the DM chose.
  it("keeps the name culture a floor and its rooms pin, and null when they pin none", () => {
    const pinned = planCloneLevel({
      site: loc({ ...site, name_culture_id: "grimoire_names_coastal" }),
      rooms: [loc({ ...room1, name_culture_id: "grimoire_names_highcairn" }), room2],
      regions: [],
      doors: [],
    });
    expect(pinned.siteInsert.name_culture_id).toBe("grimoire_names_coastal");
    expect(pinned.rooms.map((r) => r.insert.name_culture_id)).toEqual(["grimoire_names_highcairn", null]);
  });

  it("a clone of a floor is a floor: is_level carries over to the new sibling", () => {
    const level = loc({ ...site, is_level: true });
    const plan = planCloneLevel({ site: level, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.siteInsert.is_level).toBe(true);
  });

  it("a clone of a place on the floor stays a place on the floor", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.siteInsert.is_level).toBe(false);
  });

  it("never gives a cloned room its own is_level — rooms stay off the flag", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.rooms[0].insert.is_level).toBeUndefined();
  });

  it("carries the site's Drawing and blank-grid fields into the clone, alongside map_url", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.siteInsert.map_layer_url).toBe("/drawing.webp");
    expect(plan.siteInsert.map_layer_calibration).toEqual({ cells_per_image_width: 12, origin_x_pct: 0, origin_y_pct: 0 });
    expect(plan.siteInsert.plan_size).toEqual({ cols: 12, rows: 8 });
  });

  it("never gives a cloned room its own Drawing or blank grid — same as map_url", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.rooms[0].insert.map_layer_url).toBeNull();
    expect(plan.rooms[0].insert.map_layer_calibration).toBeNull();
    expect(plan.rooms[0].insert.plan_size).toBeNull();
  });

  it("carries the site's own description over to the clone, same as a room's", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.siteInsert.description).toBe("A damp crypt beneath the chapel.");
  });

  it("starts the copy as unshared DM ink: notes, tags, sharing and pins do not carry", () => {
    const worked = loc({
      ...site,
      notes: "DM only",
      tags: ["crypt"],
      is_map_shared: true,
      is_description_shared: true,
      is_npcs_shared: true,
      is_inventory_shared: true,
      audience: "members",
      audience_members: ["player-1"],
      map_pins: [{ child_location_id: "x", child_name: "x", child_type: "room", child_image_url: null, x: 0, y: 0, visible_to_players: true }],
    });
    const roomShared = loc({ ...room1, notes: "trap here", is_description_shared: true, tags: ["wet"] });
    const plan = planCloneLevel({ site: worked, rooms: [roomShared], regions: [], doors: [] });
    for (const insert of [plan.siteInsert, plan.rooms[0].insert]) {
      expect(insert.notes).toBeNull();
      expect(insert.tags).toEqual([]);
      expect(insert.is_map_shared).toBe(false);
      expect(insert.is_description_shared).toBe(false);
      expect(insert.is_npcs_shared).toBe(false);
      expect(insert.is_inventory_shared).toBe(false);
      expect(insert.audience).toBe("nobody");
      expect(insert.audience_members).toEqual([]);
      expect(insert.map_pins).toEqual([]);
    }
  });

  it("plans one room per source room, keyed by source id", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [] });
    expect(plan.rooms.map((r) => r.sourceId)).toEqual(["room-1", "room-2"]);
    expect(plan.rooms[0].insert.name).toBe("Nave");
  });

  it("carries a region's geometry but drops its cell_signature", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1],
      regions: [region({ space_location_id: "room-1" })],
      doors: [],
    });
    expect(plan.regions).toHaveLength(1);
    expect(plan.regions[0].spaceSourceId).toBe("room-1");
    expect(plan.regions[0].insert.cells).toEqual(["0,0"]);
    expect(plan.regions[0].insert.cell_signature).toBeNull();
  });

  it("carries a zone's role, kind and payload", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1],
      regions: [region({ region_role: "zone", zone_kind: "light", zone_payload: { light_level: "dim" }, label: "Gloom" })],
      doors: [],
    });
    expect(plan.regions[0].insert).toMatchObject({
      region_role: "zone",
      zone_kind: "light",
      zone_payload: { light_level: "dim" },
      label: "Gloom",
    });
  });

  it("drops a region bound to a room outside this level (a nested site)", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1],
      regions: [region({ space_location_id: "some-other-site" })],
      doors: [],
    });
    expect(plan.regions[0].spaceSourceId).toBeNull();
  });

  it("excludes a region belonging to a different site", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1],
      regions: [region({ site_location_id: "different-site" })],
      doors: [],
    });
    expect(plan.regions).toHaveLength(0);
  });

  it("plans a door between two of this level's rooms, dropping publish/feature provenance", () => {
    const plan = planCloneLevel({ site, rooms: [room1, room2], regions: [], doors: [door()] });
    expect(plan.doors).toHaveLength(1);
    expect(plan.doors[0].fromSourceId).toBe("room-1");
    expect(plan.doors[0].toSourceId).toBe("room-2");
    expect(plan.doors[0].insert.edge_key).toBeNull();
    expect(plan.doors[0].insert.dungeon_feature_id).toBeNull();
  });

  it("drops a library feature citation from a cloned door too", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1, room2],
      regions: [],
      doors: [door({ dungeon_feature_id: null, library_dungeon_feature_id: "grimoire_secret_door" })],
    });
    expect(plan.doors[0].insert.dungeon_feature_id).toBeNull();
    expect(plan.doors[0].insert.library_dungeon_feature_id).toBeNull();
  });

  it("drops a door reaching outside this level's rooms (a vertical way to another level)", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1],
      regions: [],
      doors: [door({ to_location_id: "level-2-stair-room", leads_out: false })],
    });
    expect(plan.doors).toHaveLength(0);
  });

  it("drops a door that starts outside this level's rooms", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room2],
      regions: [],
      doors: [door({ from_location_id: "level-0-stair-room", to_location_id: "room-2", leads_out: false })],
    });
    expect(plan.doors).toHaveLength(0);
  });

  it("keeps a door's own properties on the clone", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1, room2],
      regions: [],
      doors: [
        door({
          label: "Iron gate",
          is_one_way: true,
          starts_locked: true,
          lock_note: "Key is on the warden",
          is_secret: true,
          sort_order: 3,
          door_kind: "arch",
        }),
      ],
    });
    expect(plan.doors[0].insert).toMatchObject({
      label: "Iron gate",
      is_one_way: true,
      starts_locked: true,
      lock_note: "Key is on the warden",
      is_secret: true,
      sort_order: 3,
      door_kind: "arch",
    });
  });

  it("drops a one-sided door (#884) — no far room to clone toward", () => {
    const plan = planCloneLevel({
      site,
      rooms: [room1, room2],
      regions: [],
      doors: [door({ to_location_id: null, leads_out: false })],
    });
    expect(plan.doors).toHaveLength(0);
  });
});

describe("planCloneLevel ways out", () => {
  // Bug: the street door lost in a copied level, because it has no far room to remap (#1468).
  it("keeps a way that leads out, which needs no far room", () => {
    const site = loc({ id: "site", name: "Inn", parent_id: "town" });
    const room = loc({ id: "room-1", name: "Nave", parent_id: "site", location_type: "room" });
    const plan = planCloneLevel({ site, rooms: [room], regions: [], doors: [door({ from_location_id: "room-1", to_location_id: null, leads_out: true })] });
    expect(plan.doors).toEqual([expect.objectContaining({ fromSourceId: "room-1", toSourceId: null, insert: expect.objectContaining({ leads_out: true }) })]);
  });
});

describe("planCloneLevel secret blocks", () => {
  it("re-mints the secret ids in the cloned site and room descriptions", () => {
    const text = JSON.stringify({ type: "doc", content: [{ type: "secretBlock", attrs: { secretId: "orig-id" }, content: [] }] });
    const plan = planCloneLevel({
      site: loc({ id: "s", description: text }),
      rooms: [loc({ id: "r", description: text })],
      regions: [],
      doors: [],
    });
    expect(plan.siteInsert.description).not.toContain("orig-id");
    expect(plan.rooms[0]?.insert.description).not.toContain("orig-id");
    expect(plan.siteInsert.description).toContain("secretBlock");
  });
});
