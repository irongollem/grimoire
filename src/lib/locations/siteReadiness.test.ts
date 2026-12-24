import { describe, it, expect } from "vitest";
import { siteReadiness } from "./siteReadiness";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";
import type { MapStackSource } from "@/lib/locations/mapStack";

function siteLoc(over: Partial<MapStackSource> = {}): MapStackSource {
  return {
    map_url: null,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    map_layer_calibration: null,
    plan_size: null,
    ...over,
  };
}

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

describe("siteReadiness", () => {
  it("is fully unready for a bare site", () => {
    const result = siteReadiness({
      location: siteLoc(),
      spaces: [],
      regions: [],
      doors: [],
    });
    expect(result).toMatchObject({
      mapped: false,
      calibrated: false,
      traced: false,
      bound: true, // vacuously — nothing to bind
      waysOut: false,
      unboundSpaces: 0,
      untracedSpaces: 0,
      caption: null,
    });
  });

  it("is fully ready when every check passes", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp", grid_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 } }),
      spaces: [{ id: "room-1" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [{ from_location_id: "room-1", to_location_id: "room-2", leads_out: false, edge_key: "0,0:N" }],
    });
    expect(result.mapped).toBe(true);
    expect(result.calibrated).toBe(true);
    expect(result.traced).toBe(true);
    expect(result.bound).toBe(true);
    expect(result.waysOut).toBe(true);
    expect(result.oneSidedWays).toBe(0);
    expect(result.caption).toBeNull();
  });

  it("reports a placed door that leads to untraced space (#884)", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [{ from_location_id: "room-1", to_location_id: null, leads_out: false, edge_key: "0,0:N" }],
    });
    expect(result.oneSidedWays).toBe(1);
    expect(result.bound).toBe(true); // spaces/regions still agree — this is a separate gap
    expect(result.caption).toBe("1 way out leads nowhere yet");
  });

  it("does not count a way that leads out as a gap (#1468)", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [{ from_location_id: "room-1", to_location_id: null, leads_out: true, edge_key: "0,0:N" }],
    });
    expect(result.oneSidedWays).toBe(0);
  });

  it("reports an unbound traced region", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: null })],
      doors: [],
    });
    expect(result.unboundSpaces).toBe(1);
    // The room also has no BOUND region, so it counts as untraced too — the
    // caption leads with the cheaper fix (bind it) rather than the costlier one.
    expect(result.untracedSpaces).toBe(1);
    expect(result.bound).toBe(false);
    expect(result.caption).toBe("1 space unbound");
  });

  it("pluralises the unbound caption", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }, { id: "room-2" }],
      regions: [
        region({ id: "reg-1", cells: ["0,0"], space_location_id: null }),
        region({ id: "reg-2", cells: ["1,0"], space_location_id: null }),
      ],
      doors: [],
    });
    expect(result.caption).toBe("2 spaces unbound");
  });

  it("pluralises the one-sided-ways caption, and ignores a door not yet placed on an edge", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [
        { from_location_id: "room-1", to_location_id: null, leads_out: false, edge_key: "0,0:N" },
        { from_location_id: "room-1", to_location_id: null, leads_out: false, edge_key: "0,0:W" },
        { from_location_id: "room-1", to_location_id: null, leads_out: false, edge_key: null },
      ],
    });
    expect(result.oneSidedWays).toBe(2);
    expect(result.caption).toBe("2 ways out lead nowhere yet");
  });

  it("reports an untraced room when every region is already bound", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }, { id: "room-2" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [],
    });
    expect(result.unboundSpaces).toBe(0);
    expect(result.untracedSpaces).toBe(1);
    expect(result.bound).toBe(false);
    expect(result.caption).toBe("1 room untraced");
  });

  // #887 — the caption's noun follows the site's own type. A wood's untraced
  // parts are grounds; calling them rooms is the same drift the count itself
  // was fixed for in #886.
  it("says grounds, not rooms, for an untraced part of a wilds", () => {
    const result = siteReadiness({
      siteType: "wilds",
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "space-1" }, { id: "space-2" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "space-1" })],
      doors: [],
    });
    expect(result.caption).toBe("1 grounds untraced");
  });

  it("defaults to rooms when the caller does not supply a site type", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }, { id: "room-2" }, { id: "room-3" }],
      regions: [region({ id: "reg-1", cells: ["0,0"], space_location_id: "room-1" })],
      doors: [],
    });
    expect(result.caption).toBe("2 rooms untraced");
  });

  it("is mapped and calibrated from a Drawing layer alone (#884 — no Picture needed)", () => {
    const result = siteReadiness({
      location: siteLoc({
        map_layer_url: "/drawing.webp",
        map_layer_calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 },
      }),
      spaces: [],
      regions: [],
      doors: [],
    });
    expect(result.mapped).toBe(true);
    expect(result.calibrated).toBe(true);
  });

  it("ignores zone-role regions and untraced (empty-cell) regions", () => {
    const result = siteReadiness({
      location: siteLoc({ map_url: "/map.webp" }),
      spaces: [{ id: "room-1" }],
      regions: [
        region({ id: "z1", region_role: "zone", zone_kind: "hazard", cells: ["1,1"] }),
        region({ id: "r-empty", cells: [] }),
      ],
      doors: [],
    });
    expect(result.traced).toBe(false);
    expect(result.untracedSpaces).toBe(1);
  });
});
