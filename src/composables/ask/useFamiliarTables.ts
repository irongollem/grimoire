/**
 * The roll tables the Familiar can roll (#1449): the campaign's own and the switched-on books', with the two things the
 * shelf and its cards need beyond `useTableResolver`: whether both reads are in (a roll made earlier would report
 * tables still on their way as missing, or land on a stale list just after an edit), and whether one failed.
 */
import { computed } from "vue";
import { useCampaignRollTables, useLibraryRollTables } from "@/composables/dungeon-features/useRollTables";
import { useTableResolver } from "@/composables/dungeon-features/useTableResolver";

export function useFamiliarTables(wanted: () => boolean = () => true) {
  const resolver = useTableResolver(wanted);
  // The same queries as the resolver's (one request each): read here for their state.
  const own = useCampaignRollTables(wanted);
  const library = useLibraryRollTables(wanted);

  const fetching = computed(() => own.isFetching.value || library.isFetching.value);
  const loaded = computed(() => own.data.value !== undefined && library.data.value !== undefined);
  /** Both lists are in and neither is being read again. */
  const ready = computed(() => loaded.value && !fetching.value);
  const failed = computed(() => !loaded.value && (own.isError.value || library.isError.value));

  return {
    ...resolver,
    own: computed(() => own.data.value ?? []),
    library: computed(() => library.data.value ?? []),
    loaded,
    ready,
    failed,
  };
}
