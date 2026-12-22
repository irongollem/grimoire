/**
 * Where the Atlas's shared parts read from (#1460, design 13). The DM's Atlas and the player's are one screen; what
 * differs is who may see what, so every read a shared part makes goes through this. The DM's source is the default
 * (the tables, under RLS). The player screen provides `playerAtlasSource`, which reads the player projections only:
 * a shared part that called a DM read itself would send a request that comes back empty, or worse, not empty.
 */
import { computed, hasInjectionContext, inject, type ComputedRef, type InjectionKey, type MaybeRefOrGetter, type Ref } from "vue";
import { useLocationRoads } from "@/composables/locations/useLocationRoads";
import { useLocationTextSearch } from "@/composables/locations/useLocationTextSearch";
import { useAllLocations, useLocation, usePrefetchLocation } from "@/composables/locations/useLocations";
import { useTravel } from "@/composables/locations/useTravel";
import { useWindowPlaceIds } from "@/composables/locations/useWindowPlaceIds";
import { standInStack } from "@/lib/locations/standIn";
import type { MapStack } from "@/lib/locations/mapStack";
import type { Road } from "@/lib/travel/roads";
import { useRowsAbove } from "@/mapwright/public/usePlaceMap";
import { useCampaignStore } from "@/stores/campaign";
import type { Location, LocationSummary } from "@/types/location.types";

/** The map columns of a place above the one on the table. */
export type AtlasMapRow = Pick<Location, "id" | "parent_id" | "location_type" | "name" | "map_url" | "map_recipe" | "map_pins" | "map_scale">;

export interface AtlasSource {
  /** Every place this reader may see in the campaign. */
  usePlaces(enabled?: () => boolean, campaignId?: MaybeRefOrGetter<string | null>): {
    data: Ref<LocationSummary[] | undefined>;
    isLoading: Ref<boolean>;
    isError: Ref<boolean>;
  };
  /** One place in full. `isError` when it cannot be had: for a player, a place not revealed to them. */
  usePlace(id: MaybeRefOrGetter<string | null>): { data: Ref<Location | null | undefined>; isError: Ref<boolean> };
  /** Ids of the places whose text beyond the name contains `query`, and the term they answer. */
  useTextSearch(query: Readonly<Ref<string>>): { matchedIds: Readonly<Ref<ReadonlySet<string>>>; matchedTerm: Readonly<Ref<string | null>> };
  /** The places above this one, with their map columns. */
  useRowsAbove(place: MaybeRefOrGetter<Location | null | undefined>): {
    rows: Ref<readonly AtlasMapRow[] | undefined>;
    pending: Ref<boolean>;
    error: Ref<unknown>;
  };
  useRoads(): { data: Ref<Road[] | undefined> };
  useTravel(): Pick<ReturnType<typeof useTravel>, "terrains" | "ways" | "companionSpeed" | "openLand">;
  /** The place the party's flag, chip and route start from; null where this reader is not to know. */
  usePartyPlaceId(): ComputedRef<string | null>;
  useWindowPlaceIds(): Readonly<Ref<ReadonlySet<string>>>;
  /** Warm a place's full read on hover or focus. */
  usePrefetchPlace(): (id: string) => void;
  /** The picture for a place with no map anywhere above it. */
  standInStack(): MapStack;
}

export const dmAtlasSource: AtlasSource = {
  usePlaces: (enabled, campaignId) => useAllLocations(enabled, campaignId),
  usePlace: (id) => useLocation(id),
  useTextSearch: (query) => useLocationTextSearch(query),
  useRowsAbove: (place) => useRowsAbove(place),
  useRoads: () => useLocationRoads(),
  useTravel: () => useTravel(),
  usePartyPlaceId: () => {
    const campaign = useCampaignStore();
    return computed(() => campaign.activeCampaign?.current_location_id ?? null);
  },
  useWindowPlaceIds: () => useWindowPlaceIds(),
  usePrefetchPlace: () => usePrefetchLocation(),
  standInStack: () => standInStack(),
};

export const ATLAS_SOURCE: InjectionKey<AtlasSource> = Symbol("atlasSource");

export function useAtlasSource(): AtlasSource {
  return hasInjectionContext() ? inject(ATLAS_SOURCE, dmAtlasSource) : dmAtlasSource;
}
