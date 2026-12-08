import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";

/**
 * The site whose map traces a place as one of its rooms (`location_map_regions` with `region_role = 'space'`), as a
 * map from the room's id to the site's id: the shape `siteOf` takes. Empty when nothing traces the place, and null
 * while the read is out, so the table does not hide its map on a guess.
 *
 * The key sits under `location-map-regions`, the root the campaign doorbell invalidates when a region changes
 * (`SIGNAL_KEYS`), so a retraced room reaches this read without a poll.
 */
export function useTracingSite(placeId: MaybeRefOrGetter<string | null>) {
  const query = useQuery({
    queryKey: computed(() => ["location-map-regions", "traced-in", toValue(placeId)] as const),
    queryFn: async ({ queryKey: [, , id] }): Promise<Map<string, string>> => {
      if (id === null) throw new Error("useTracingSite read without a place");
      const { data, error } = await supabase
        .from("location_map_regions")
        .select("site_location_id")
        .eq("space_location_id", id)
        .eq("region_role", "space")
        .limit(1);
      if (error) throw error;
      const site = data[0]?.site_location_id;
      return site ? new Map([[id, site]]) : new Map();
    },
    enabled: () => toValue(placeId) !== null,
  });
  /** Null until read; an empty map once it is known nothing traces the place (or there is no place). */
  const tracedIn = computed<ReadonlyMap<string, string> | null>(() =>
    toValue(placeId) === null ? new Map() : (query.data.value ?? null),
  );
  return { tracedIn };
}
