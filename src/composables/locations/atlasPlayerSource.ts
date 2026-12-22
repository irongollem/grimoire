/**
 * The Atlas as a player reads it (#1460): the player projections and nothing else. A player has no read on
 * `locations`; `get_player_visible_locations` hands back the revealed places, with `parent_id` pointing at the
 * nearest revealed place above and the map columns only where the map is shared. Every count, list, pin and
 * breadcrumb comes from that one list, so a place outside it does not exist here.
 */
import { computed, toValue } from "vue";
import { usePlayerLocationRoads } from "@/composables/locations/usePlayerLocationRoads";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { unchartedStack } from "@/lib/locations/uncharted";
import { useCampaignStore } from "@/stores/campaign";
import { extractTiptapText } from "@/lib/utils";
import { campaignTerrains, campaignWays } from "@/rules/travelSpeed";
import type { AtlasSource } from "./atlasSource";

export const playerAtlasSource: AtlasSource = {
  usePlaces: (enabled) => useSharedLocations(enabled),

  usePlace(id) {
    const list = useSharedLocations();
    const data = computed(() => {
      const wanted = toValue(id);
      return wanted ? (list.data.value?.find((place) => place.id === wanted) ?? null) : null;
    });
    const isError = computed(() => !!toValue(id) && (list.isError.value || (list.data.value !== undefined && !data.value)));
    return { data, isError };
  },

  // Over the revealed list itself: the DM's text search reads notes and unrevealed places.
  useTextSearch(query) {
    const list = useSharedLocations();
    const matchedTerm = computed(() => query.value.trim());
    const matchedIds = computed(() => {
      const needle = matchedTerm.value.toLowerCase();
      const hits = (list.data.value ?? []).filter(
        (place) =>
          (place.player_summary ?? "").toLowerCase().includes(needle) ||
          extractTiptapText(place.description, Infinity).toLowerCase().includes(needle),
      );
      return new Set(hits.map((place) => place.id));
    });
    return { matchedIds, matchedTerm };
  },

  useRowsAbove(place) {
    const list = useSharedLocations();
    return {
      rows: computed(() => list.data.value),
      pending: computed(() => !!toValue(place) && list.isPending.value),
      error: list.error,
    };
  },

  useRoads: () => usePlayerLocationRoads(),

  // The campaign's own terrains and ways are the DM's to read, so a player's times are the books'.
  useTravel() {
    const campaign = useCampaignStore();
    return {
      terrains: computed(() => campaignTerrains([])),
      ways: computed(() => campaignWays([]).filter((w) => (w.mph !== null && w.mph > 0) || w.speedFeet !== null)),
      companionSpeed: () => null,
      openLand: computed(() => campaign.activeCampaign?.open_land_terrain ?? "difficult"),
    };
  },

  // The campaign row names where the party is whether or not that place is revealed. Only a revealed one is passed
  // on: an unrevealed id must not become a flag on a place above it, a chip, a route or a count.
  usePartyPlaceId() {
    const campaign = useCampaignStore();
    const list = useSharedLocations();
    return computed(() => {
      const at = campaign.activeCampaign?.current_location_id;
      return at && list.data.value?.some((place) => place.id === at) ? at : null;
    });
  },

  // A window is drawn from its recipe, which players never get.
  useWindowPlaceIds: () => computed<ReadonlySet<string>>(() => new Set()),
  // The list already holds every row in full.
  usePrefetchPlace: () => () => {},
  standInStack: () => unchartedStack(),
};
