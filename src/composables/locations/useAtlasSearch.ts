import { computed, type Ref } from "vue";
import { LOCATION_TEXT_SEARCH_MIN_LENGTH, useLocationTextSearch } from "@/composables/locations/useLocationTextSearch";
import { chooseMatchTerm } from "@/lib/locations/matchTerm";
import { rankLocationMatches } from "@/lib/locations/searchRank";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { LocationSummary } from "@/types/location.types";

/** The places card's search (#1460, design 13 frame 03): the ranked matches while a filter is active. */
export function useAtlasSearch(locations: Readonly<Ref<LocationSummary[]>>) {
  const locationsUi = useLocationsUiStore();
  const searchText = computed(() => locationsUi.locationsSearch);
  const { matchedIds: textMatchedIds, matchedTerm } = useLocationTextSearch(searchText);

  const rankedMatches = computed(() => {
    if (!locationsUi.locationsHasActiveFilters) return [];
    // One term for name, tag and text matching alike, so the list moves in one
    // step when the database answer lands and never mixes two terms.
    const { term, useTextMatches } = chooseMatchTerm(
      locationsUi.locationsSearch,
      matchedTerm.value,
      LOCATION_TEXT_SEARCH_MIN_LENGTH,
    );
    // Name and tags are on the slim list; description and notes are matched in
    // the database (`useLocationTextSearch`) and arrive as ids.
    return rankLocationMatches(locations.value, {
      term,
      type: locationsUi.locationsFilterType,
      textIds: useTextMatches ? textMatchedIds.value : new Set<string>(),
    });
  });
  const matches = computed(() => rankedMatches.value.map((m) => m.loc));
  const textOnlyIds = computed(
    () => new Set(rankedMatches.value.filter((m) => m.textOnly).map((m) => m.loc.id)),
  );

  /**
   * Enter in the search box: the best match for what is typed now. The drawn list
   * waits for the database to answer the settled term, so a quick Enter after
   * retyping would otherwise open a match of the previous term.
   */
  function firstMatchId(): string | null {
    if (!locationsUi.locationsHasActiveFilters) return null;
    const term = locationsUi.locationsSearch.trim();
    const [first] = rankLocationMatches(locations.value, {
      term,
      type: locationsUi.locationsFilterType,
      textIds: matchedTerm.value === term ? textMatchedIds.value : new Set<string>(),
    });
    return first ? first.loc.id : null;
  }

  return { matches, textOnlyIds, firstMatchId };
}
