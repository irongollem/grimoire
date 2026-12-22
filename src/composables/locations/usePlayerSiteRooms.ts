import { computed } from "vue";
import { exploredRooms, usePlayerVisibleSiteState, wayCount } from "@/composables/locations/usePlayerVisibleSiteState";
import { isSiteType, spaceNoun } from "@/lib/locations/tiers";
import { pluralizeCount } from "@/lib/utils";
import type { Location } from "@/types/location.types";

/**
 * The rooms of a site the party has walked, for a player (#868). Nothing until the site's map is shared and something
 * is walked: a heading over an empty list would say there is more here before the party found it.
 */
export function usePlayerSiteRooms(site: () => Pick<Location, "id" | "location_type" | "is_map_shared"> | null | undefined) {
  const siteId = computed(() => {
    const at = site();
    return at && isSiteType(at.location_type) ? at.id : "";
  });
  const { data: plan } = usePlayerVisibleSiteState(siteId);
  const rooms = computed(() => (site()?.is_map_shared && plan.value ? exploredRooms(plan.value) : []));
  // The noun follows the site's own type (#886, #887): a wilds site's walked parts are grounds, not rooms.
  const roomsLabel = computed(() => {
    const { singular, plural } = spaceNoun(site()?.location_type);
    return `${pluralizeCount(rooms.value.length, singular, plural)} walked`;
  });
  const waysLabel = computed(() => {
    const n = plan.value ? wayCount(plan.value) : 0;
    return `${n} ${n === 1 ? "way" : "ways"} on`;
  });
  return { plan: computed(() => plan.value), rooms, roomsLabel, waysLabel };
}
