// Which map a place is on, read as the migration's `make_place_map` reads it (#1419): the place's own map, else the
// map of the site that traces it as a room (`location_map_regions.space_location_id`). Never an ancestor's: a building
// in a mapped city is not on the city's map.

import type { SupabaseClient } from "@supabase/supabase-js";
import { hasAnyMapLayer } from "../../../src/lib/locations/mapStack.ts";
import type { PlaceForMap } from "../../../src/aiTable/public/placeMap.ts";

/** The map columns, with `source_map_id`: a drawing bound to a place is its map even before it has a picture. */
export const PLACE_MAP_COLUMNS = "id, parent_id, map_url, grid_calibration, map_layer_url, map_layer_stand_url, map_layer_calibration, plan_size, source_map_id";

export type PlaceWithDrawing = PlaceForMap & { source_map_id: string | null };

/** The place and the site that traces it, as `siteOf` reads them. A place outside the campaign is not read. */
export async function readPlaceMap(
  client: SupabaseClient,
  campaignId: string,
  placeId: string,
): Promise<{ byId: Map<string, PlaceWithDrawing>; tracedIn: Map<string, string> }> {
  const byId = new Map<string, PlaceWithDrawing>();
  const tracedIn = new Map<string, string>();
  const own = await client.from("locations").select(PLACE_MAP_COLUMNS).eq("id", placeId).eq("campaign_id", campaignId).maybeSingle();
  if (own.error) throw own.error;
  if (own.data === null) return { byId, tracedIn };
  byId.set(placeId, own.data as unknown as PlaceWithDrawing);
  const regions = await client.from("location_map_regions").select("site_location_id").eq("space_location_id", placeId).eq("region_role", "space");
  if (regions.error) throw regions.error;
  const siteIds = [...new Set((regions.data ?? []).map((r) => r.site_location_id as string))];
  if (siteIds.length === 0) return { byId, tracedIn };
  const sites = await client.from("locations").select(PLACE_MAP_COLUMNS).in("id", siteIds).eq("campaign_id", campaignId);
  if (sites.error) throw sites.error;
  const rows = (sites.data ?? []) as unknown as PlaceWithDrawing[];
  for (const site of rows) byId.set(site.id, site);
  // A place traced on two maps is on the first that has one drawn.
  const mapped = rows.find((site) => hasAnyMapLayer(site) || site.source_map_id !== null);
  if (mapped !== undefined) tracedIn.set(placeId, mapped.id);
  return { byId, tracedIn };
}
