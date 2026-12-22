/**
 * The player's Atlas table (#1460, frames 15, 20, 21 and 22): `useAtlasTable` with nothing that writes, the pins of
 * the revealed places, and a site as the composed plan of what the party has walked.
 */
import { computed, type Ref } from "vue";
import { useAtlasTable, type AtlasTableOptions, type ShownMap } from "@/composables/locations/useAtlasTable";
import { usePlayerVisibleSiteState } from "@/composables/locations/usePlayerVisibleSiteState";
import { refreshPinMetadata } from "@/lib/locations/mapPins";
import type { MapStack } from "@/lib/locations/mapStack";
import { playerSiteShown } from "@/lib/locations/playerSiteShown";
import { isSiteType } from "@/lib/locations/tiers";
import type { Location } from "@/types/location.types";

function usePlayerSite(mapPlace: Ref<Location | null>, stack: Ref<MapStack>) {
  const siteId = computed(() => (mapPlace.value && isSiteType(mapPlace.value.location_type) ? mapPlace.value.id : ""));
  const { data: walked, isError } = usePlayerVisibleSiteState(siteId);
  return computed<ShownMap | null>(() => {
    const site = mapPlace.value;
    if (!site || !siteId.value) return { stack: stack.value, plan: null };
    // Wait for what was walked rather than show something else first. A failed read shows no plan.
    if (walked.value === undefined && !isError.value) return null;
    return playerSiteShown(site, walked.value);
  });
}

export function useAtlasPlayerTable(options: Omit<AtlasTableOptions, "usePins" | "useShown" | "canZoom" | "tapMap" | "dismiss" | "toolTakesEscape">) {
  return useAtlasTable({
    ...options,
    useShown: usePlayerSite,
    // A zoom draws both pictures whole, which for a site is the DM's own drawing.
    canZoom: (from, to) => !isSiteType(from.location_type) && !(to && isSiteType(to.location_type)),
    // A site's pins were placed on the DM's drawing; on the composed plan they would stand anywhere.
    usePins: (row) =>
      computed(() => {
        const on = row.value;
        if (!on || isSiteType(on.location_type)) return [];
        // The pin's stored name and art may be old; the revealed list has the current ones.
        return refreshPinMetadata(on.map_pins, [...options.index().byId.values()]);
      }),
  });
}
