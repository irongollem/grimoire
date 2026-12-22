/**
 * What a site's plan paints over its picture (#868): ways, Prepared marks, room-fact shading and the Show bar's
 * tallies. Shared by `LocationMap` (the in-page map) and `AtlasTable` (#1460, frame 06).
 */
import { computed, toValue, watch, type MaybeRefOrGetter } from "vue";
import { useLocationStateForRooms } from "@/composables/locations/useLocationState";
import { useSiteDoors } from "@/composables/locations/useSiteDoors";
import { useSitePrepared } from "@/composables/locations/useSitePrepared";
import { isSiteType } from "@/lib/locations/tiers";
import type { RoomFacts } from "@/lib/locations/planCanvas";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { BindableSpace, LocationMapRegion } from "@/types/locationMapRegion.types";

export function useSiteMapLayers(
  spaces: MaybeRefOrGetter<BindableSpace[]>,
  regions: MaybeRefOrGetter<LocationMapRegion[]>,
) {
  const spaceIds = computed(() => toValue(spaces).map((s) => s.id));

  /** Bound spaces that are themselves a nested site (#818): a click on one descends. */
  const nestedSiteIds = computed(
    () => new Set(toValue(spaces).filter((s) => s.location_type && isSiteType(s.location_type)).map((s) => s.id)),
  );

  const { data: siteDoors } = useSiteDoors(spaceIds);
  const { marks: preparedMarks, counts: preparedCounts } = useSitePrepared(spaceIds, computed(() => toValue(regions)));

  // One batched query for every bound space's explored/cleared/looted facts (#868, frame 01), reduced to booleans:
  // the fact log's missing-vs-false distinction has no visual on a plan.
  const { stateOf } = useLocationStateForRooms(spaceIds);
  const roomState = computed<ReadonlyMap<string, RoomFacts>>(
    () =>
      new Map(
        spaceIds.value.map((id) => [
          id,
          {
            explored: stateOf(id, "explored")?.value === true,
            cleared: stateOf(id, "cleared")?.value === true,
            looted: stateOf(id, "looted")?.value === true,
          },
        ]),
      ),
  );
  const hasRoomFacts = computed(() => [...roomState.value.values()].some((f) => f.explored || f.cleared || f.looted));

  const layerCounts = computed(() => ({
    spaces: toValue(spaces).length,
    ways: siteDoors.value?.length ?? 0,
    zones: toValue(regions).filter((r) => r.region_role === "zone").length,
    prepared: preparedMarks.value.length,
  }));

  // A structural layer that now has content, and that the DM has not explicitly hidden, is switched on (#880).
  // Immediate: the first render of an already-populated site is exactly when a layer needs revealing.
  const ui = useLocationsUiStore();
  watch(layerCounts, (counts) => ui.revealPopulatedSiteMapLayers(counts), { immediate: true });

  return { siteDoors, preparedMarks, preparedCounts, roomState, hasRoomFacts, nestedSiteIds, layerCounts };
}
