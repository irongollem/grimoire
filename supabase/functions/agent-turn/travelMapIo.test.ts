import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTravelMapLine, mapOfRow, pictureSize, pinsFrom, windingFrom } from "./travelMapIo.ts";

const scale = { unit: "mi", distance: 100, a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } };
const pin = { child_location_id: "a", child_name: "Alder", child_type: "city", child_image_url: null, x: 0.2, y: 0.5, visible_to_players: true };

describe("windingFrom", () => {
  // Bug caught: a campaign that never touched the rule read as "off", so nobody's line was lengthened.
  it("is the rule's default of 1.5 when the campaign has no row for it", () => {
    expect(windingFrom(null)).toBe(1.5);
    expect(windingFrom({ enabled: true, config: null })).toBe(1.5);
  });

  // Bug caught: Off the Road switched off but the line still lengthened.
  it("is 1 when the rule is switched off, whatever its factor", () => {
    expect(windingFrom({ enabled: false, config: { factor: 2 } })).toBe(1);
  });

  it("takes the campaign's factor, held to the rule's range of 1 to 3", () => {
    expect(windingFrom({ enabled: true, config: { factor: 2 } })).toBe(2);
    expect(windingFrom({ enabled: true, config: { factor: 9 } })).toBe(3);
    expect(windingFrom({ enabled: true, config: { factor: 0.2 } })).toBe(1);
    expect(windingFrom({ enabled: true, config: { factor: "2" } })).toBe(1.5);
  });
});

describe("pinsFrom", () => {
  // Bug caught: a malformed pin measured from NaN, or from the corner of the map.
  it("keeps the pins a distance can be measured from and drops the rest", () => {
    expect(pinsFrom([pin, { ...pin, x: 3 }, { child_location_id: 7, x: 0, y: 0 }, null, "x"]).map((p) => p.child_location_id)).toEqual(["a"]);
    expect(pinsFrom(null)).toEqual([]);
  });
});

describe("mapOfRow", () => {
  const row = { name: "The Region", map_url: "https://x/map.png", map_scale: scale, map_pins: [pin] };

  it("is the map with its scale, pins and the picture's size", async () => {
    const map = await mapOfRow(row, async () => ({ width: 1000, height: 500 }));
    expect(map).toMatchObject({ name: "The Region", size: { width: 1000, height: 500 }, scale: { distance: 100 } });
    expect(map?.pins).toHaveLength(1);
  });

  // Bug caught: a picture fetched for a map that could never be measured.
  it("fetches no picture for a map with no scale, and is null for one with no picture or an unreadable one", async () => {
    let fetched = 0;
    const sizeOf = async () => { fetched += 1; return { width: 1, height: 1 }; };
    expect(await mapOfRow({ ...row, map_scale: null }, sizeOf)).toBeNull();
    expect(await mapOfRow({ ...row, map_url: null }, sizeOf)).toBeNull();
    expect(fetched).toBe(0);
    expect(await mapOfRow(row, async () => null)).toBeNull();
  });
});

// A query builder that records the filters it was given and answers with one row.
function fakeClient(tables: Record<string, unknown>) {
  const filters: Record<string, [string, unknown][]> = {};
  const client = {
    from(table: string) {
      filters[table] = [];
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => { filters[table].push([column, value]); return chain; },
        maybeSingle: async () => ({ data: tables[table] ?? null, error: null }),
      };
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, filters };
}

describe("loadTravelMapLine", () => {
  const row = { name: "The Region", map_url: "https://x/map.png", map_scale: scale, map_pins: [pin] };

  it("reads the open land and the winding, and a campaign with neither row gets the defaults", async () => {
    const { client } = fakeClient({});
    const line = await loadTravelMapLine(client, "c1", async () => null);
    expect(line.openLand).toEqual({ terrain: "difficult", winding: 1.5 });
  });

  // Bug caught: another campaign's place read by id, since the query named only the place.
  it("reads a place scoped to the campaign, and the picture once however often it is asked", async () => {
    const { client, filters } = fakeClient({ campaigns: { open_land_terrain: "snow" }, campaign_rules: { enabled: false, config: null }, locations: row });
    let fetched = 0;
    const line = await loadTravelMapLine(client, "c1", async () => { fetched += 1; return { width: 1000, height: 500 }; });
    expect(line.openLand).toEqual({ terrain: "snow", winding: 1 });
    await Promise.all([line.mapOf("p1"), line.mapOf("p1")]);
    expect(filters.locations).toContainEqual(["campaign_id", "c1"]);
    expect(fetched).toBe(1);
  });

  it("is null for a place that is not found", async () => {
    const { client } = fakeClient({});
    expect(await (await loadTravelMapLine(client, "c1", async () => null)).mapOf("p1")).toBeNull();
  });
});

describe("pictureSize", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // `map_url` is text a DM wrote: fetched as it stands, it would let anyone point the server at an internal address.
  it("never fetches a map URL that is not this project's storage", async () => {
    vi.stubGlobal("Deno", { env: { get: (key: string) => (key === "SUPABASE_URL" ? "https://ref.supabase.co" : undefined) } });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await pictureSize("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(await pictureSize("https://evil.example/map.png")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads a picture in this project's storage", async () => {
    vi.stubGlobal("Deno", { env: { get: (key: string) => (key === "SUPABASE_URL" ? "https://ref.supabase.co" : undefined) } });
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    new DataView(png.buffer).setUint32(16, 640);
    new DataView(png.buffer).setUint32(20, 480);
    const fetcher = vi.fn(async () => new Response(png, { status: 206 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await pictureSize("https://ref.supabase.co/storage/v1/object/public/location-maps/u/map.png")).toEqual({ width: 640, height: 480 });
  });
});
