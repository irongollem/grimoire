import { computed } from "vue";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { usePlayerLocationRoads } from "@/composables/locations/usePlayerLocationRoads";
import { roadsFrom, type Road } from "@/lib/travel/roads";

export interface KnownRoad {
  road: Road;
  /** The far end's name. */
  name: string;
}

/** The roads from a place whose far end this player can name (#1222). A road to anywhere else is not listed. */
export function usePlayerKnownRoads(placeId: () => string | null) {
  const { data: roads } = usePlayerLocationRoads();
  const { data: knownPlaces } = useSharedLocations();
  return computed<KnownRoad[]>(() => {
    const from = placeId();
    if (!from || !roads.value || !knownPlaces.value) return [];
    const names = new Map(knownPlaces.value.map((p) => [p.id, p.name]));
    return roadsFrom(from, roads.value).flatMap(({ road, otherId }) => {
      const name = names.get(otherId);
      return name === undefined ? [] : [{ road, name }];
    });
  });
}
