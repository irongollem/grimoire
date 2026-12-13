import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useCampaignLinkEnds } from "@/composables/connections/useConnections";
import { useAllLocations, useLocationTree } from "@/composables/locations/useLocations";
import { connectedNpcIds, filterNpcs } from "@/lib/npcs/filterNpcs";

/** The list's filter values, as the UI store holds them. */
export interface NpcFilterValues {
  search: string;
  statusFilter: string;
  relFilter: string;
  locationFilter: string;
  partyMemberFilter: string;
}

/**
 * The campaign's NPCs that pass the filters, unsorted. The list and the phone's
 * "Show N" button both read this, so they cannot disagree about who matches.
 */
export function useFilteredNpcs(values: MaybeRefOrGetter<NpcFilterValues>) {
  const { data: npcs, isLoading } = useNpcs();
  const { data: allLocations } = useAllLocations();
  const { getDescendantIds } = useLocationTree();
  // Read only while the party-member filter has a value: the list itself needs no links.
  const { data: links } = useCampaignLinkEnds(() => toValue(values).partyMemberFilter !== "");

  const locationNames = computed(
    () => new Map((allLocations.value ?? []).map((loc) => [loc.id, loc.name])),
  );

  const filtered = computed(() => {
    const v = toValue(values);
    return filterNpcs(
      npcs.value ?? [],
      {
        search: v.search,
        status: v.statusFilter,
        relationship: v.relFilter,
        locationIds: v.locationFilter ? getDescendantIds(v.locationFilter) : null,
        connectedIds: v.partyMemberFilter ? connectedNpcIds(links.value ?? [], v.partyMemberFilter) : null,
      },
      locationNames.value,
    );
  });

  return { npcs, isLoading, locationNames, filtered };
}
