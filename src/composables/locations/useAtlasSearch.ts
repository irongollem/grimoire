import { computed, type Ref } from "vue";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { LOCATION_TEXT_SEARCH_MIN_LENGTH } from "@/composables/locations/useLocationTextSearch";
import { chooseMatchTerm } from "@/lib/locations/matchTerm";
import { rankLocationMatches } from "@/lib/locations/searchRank";
import type { LocationSummary } from "@/types/location.types";

/**
 * The places card's search (#1460, design 13 frame 03): the ranked matches while a filter is active. The DM and the
 * player each keep their own filter, and the source says how text past the name is searched.
 */
export function useAtlasSearch(
  locations: Readonly<Ref<LocationSummary[]>>,
  search: Readonly<Ref<string>>,
  type: Readonly<Ref<string>>,
) {
  const { matchedIds: textMatchedIds, matchedTerm } = useAtlasSource().useTextSearch(search);
  const isFiltered = computed(() => search.value !== "" || type.value !== "all");

  const rankedMatches = computed(() => {
    if (!isFiltered.value) return [];
    // One term for name, tag and text matching alike, so the list moves in one
    // step when the database answer lands and never mixes two terms.
    const { term, useTextMatches } = chooseMatchTerm(
      search.value,
      matchedTerm.value,
      LOCATION_TEXT_SEARCH_MIN_LENGTH,
    );
    // Name and tags are on the slim list; the rest of the text is matched by the
    // source and arrives as ids.
    return rankLocationMatches(locations.value, {
      term,
      type: type.value,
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
    if (!isFiltered.value) return null;
    const term = search.value.trim();
    const [first] = rankLocationMatches(locations.value, {
      term,
      type: type.value,
      textIds: matchedTerm.value === term ? textMatchedIds.value : new Set<string>(),
    });
    return first ? first.loc.id : null;
  }

  return { matches, textOnlyIds, firstMatchId };
}
