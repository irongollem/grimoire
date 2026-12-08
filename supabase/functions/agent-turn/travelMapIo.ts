// What a journey with no road needs beyond the roads (#1222, story 8): the campaign's open land, the "Off the Road"
// rule, and the map two places share, read only when a journey asks for it.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchImageDimensions } from "../_shared/imageSize.ts";
import { isSafeStorageUrl } from "../_shared/storage-url.ts";
import { parseMapScale, type ImageSize } from "../../../src/lib/locations/mapScale.ts";
import type { MapPin } from "../../../src/types/location.types.ts";
import type { TravelMapOf } from "../_shared/agent/travel.ts";

/** The rule's own numbers (`src/rules/optionalRules.ts`, "Off the Road"): on unless the campaign switched it off. */
const OFF_ROAD_DEFAULT_FACTOR = 1.5;
const OFF_ROAD_MIN = 1;
const OFF_ROAD_MAX = 3;
/** The terrain a campaign has until it picks one (`campaigns.open_land_terrain`'s default). */
const DEFAULT_OPEN_LAND = "difficult";

/**
 * How much the straight line on a map is lengthened: 1 with the rule off, else its factor. A campaign with no row
 * for the rule plays by its default (on, 1.5), and a factor outside the rule's range is not trusted.
 */
export function windingFrom(row: { enabled: boolean; config: unknown } | null): number {
  if (row !== null && !row.enabled) return 1;
  const stored = typeof row?.config === "object" && row.config !== null ? (row.config as Record<string, unknown>).factor : undefined;
  const factor = typeof stored === "number" && Number.isFinite(stored) ? stored : OFF_ROAD_DEFAULT_FACTOR;
  return Math.min(OFF_ROAD_MAX, Math.max(OFF_ROAD_MIN, factor));
}

/** The pins of a `locations.map_pins` value that a distance can be measured from; anything malformed is not a pin. */
export function pinsFrom(raw: unknown): MapPin[] {
  if (!Array.isArray(raw)) return [];
  const fraction = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
  return raw.flatMap((entry): MapPin[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const p = entry as Record<string, unknown>;
    if (typeof p.child_location_id !== "string" || !fraction(p.x) || !fraction(p.y)) return [];
    return [{ ...(p as unknown as MapPin), child_name: typeof p.child_name === "string" ? p.child_name : "a place" }];
  });
}

/** A place row as a journey measures it, or null with no scale, no picture or a picture whose size is unknown. */
export async function mapOfRow(
  row: { name: unknown; map_url: unknown; map_scale: unknown; map_pins: unknown },
  sizeOf: (url: string) => Promise<ImageSize | null>,
): Promise<TravelMapOf | null> {
  const scale = parseMapScale(row.map_scale);
  // The scale is checked first: the picture is only fetched for a map that could be measured at all.
  if (scale === null || typeof row.map_url !== "string" || row.map_url === "" || typeof row.name !== "string") return null;
  const size = await sizeOf(row.map_url);
  return size === null ? null : { name: row.name, scale, pins: pinsFrom(row.map_pins), size };
}

/**
 * A picture that cannot be reached is a map that cannot be measured, not a turn that fails. `map_url` is text a DM
 * wrote, so the server fetches it only when it is this project's own storage (the SSRF guard every server-side
 * picture fetch passes), never following a redirect and never waiting long.
 */
export async function pictureSize(url: string): Promise<ImageSize | null> {
  if (!isSafeStorageUrl(url)) return null;
  try {
    return await fetchImageDimensions(url);
  } catch {
    return null;
  }
}

/**
 * The inputs of a journey by the map's line: the open land and the winding are read now (two small rows), the map
 * of a shared place and its picture's size only when `mapOf` is called, and then once per place.
 */
export async function loadTravelMapLine(
  supabase: SupabaseClient,
  campaignId: string,
  sizeOf: (url: string) => Promise<ImageSize | null> = pictureSize,
): Promise<{ openLand: { terrain: string; winding: number }; mapOf: (placeId: string) => Promise<TravelMapOf | null> }> {
  const [campaign, rule] = await Promise.all([
    supabase.from("campaigns").select("open_land_terrain").eq("id", campaignId).maybeSingle(),
    supabase.from("campaign_rules").select("enabled, config").eq("campaign_id", campaignId).eq("rule_key", "off_road").maybeSingle(),
  ]);
  if (campaign.error) throw campaign.error;
  if (rule.error) throw rule.error;
  const cache = new Map<string, Promise<TravelMapOf | null>>();
  const read = async (placeId: string): Promise<TravelMapOf | null> => {
    const { data, error } = await supabase.from("locations").select("name, map_url, map_scale, map_pins").eq("id", placeId).eq("campaign_id", campaignId).maybeSingle();
    if (error) throw error;
    return data === null ? null : mapOfRow(data, sizeOf);
  };
  return {
    openLand: { terrain: campaign.data?.open_land_terrain ?? DEFAULT_OPEN_LAND, winding: windingFrom(rule.data) },
    mapOf: (placeId) => {
      const known = cache.get(placeId);
      if (known !== undefined) return known;
      const started = read(placeId);
      cache.set(placeId, started);
      return started;
    },
  };
}
