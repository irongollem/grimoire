import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { readJson } from "@/lib/readJson";
import { useCampaignStore } from "@/stores/campaign";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useCatalogueBrowse, useSettledSearch } from "@/composables/library/useCatalogueBrowse";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import type { SpellBrowseRow } from "@/types/spell.types";

export const SPELL_BROWSE_PAGE_SIZE = 48;

export interface SpellBrowseFilters {
  search: string;
  /** "" = all, "0".."9". */
  level: string;
  school: string;
  class: string;
  /** "all" | "custom" | a library source slug. */
  source: string;
  /** Spell ids admitted by the class filter whatever their `classes` say: a subclass's expanded list. */
  extraIds?: readonly string[];
}

/** What `browse_spells` reports about the whole filtered result. Only the
 *  first page (offset 0) carries it. */
interface SpellBrowseSummary {
  total: number;
  selectable_ids: string[];
}

interface SpellBrowsePage extends Partial<SpellBrowseSummary> {
  rows: SpellBrowseRow[];
}

async function fetchPage(
  slugs: string[],
  ruleset: string,
  campaignId: string | null,
  f: SpellBrowseFilters,
  offset: number,
  limit = SPELL_BROWSE_PAGE_SIZE,
): Promise<SpellBrowsePage> {
  const search = f.search.trim();
  const { data, error } = await supabase.rpc("browse_spells", {
    p_slugs: slugs,
    p_ruleset: ruleset,
    p_campaign_id: campaignId ?? undefined,
    p_search: search === "" ? undefined : search,
    p_level: f.level === "" ? undefined : parseInt(f.level, 10),
    p_school: f.school === "" ? undefined : f.school,
    p_class: f.class === "" ? undefined : f.class,
    p_source: f.source === "" ? "all" : f.source,
    p_limit: limit,
    p_offset: offset,
    p_extra_ids: f.extraIds && f.extraIds.length > 0 ? [...f.extraIds] : undefined,
  });
  if (error) throw error;
  return readJson<SpellBrowsePage>(data);
}

const NO_FILTERS: SpellBrowseFilters = { search: "", level: "", school: "", class: "", source: "all" };

const isFiltered = (f: SpellBrowseFilters) =>
  f.search !== "" || f.level !== "" || f.school !== "" || f.class !== "" || (f.source !== "" && f.source !== "all");

/**
 * The Spellbook page, one server page at a time (#972). Membership, order and
 * filters live in `browse_spells`; this only asks for the next 48. Keyed under
 * `["spells"]` so every spell mutation reaches it.
 */
export function useSpellBrowse(filters: MaybeRefOrGetter<SpellBrowseFilters>) {
  const campaign = useCampaignStore();
  const { ruleset } = useRuleset();
  const { slugs } = useLibrarySourceSlugs();

  const search = useSettledSearch(() => toValue(filters).search);
  const effective = computed<SpellBrowseFilters>(() => ({ ...toValue(filters), search: search.value }));

  const browse = useCatalogueBrowse<SpellBrowseRow, SpellBrowsePage>({
    queryKey: () => {
      const f = effective.value;
      return [
        "spells", "browse", slugs.value, ruleset.value, campaign.activeCampaignId,
        f.search, f.level, f.school, f.class, f.source, f.extraIds ?? [],
      ] as const;
    },
    fetchPage: (offset) => {
      const s = slugs.value;
      if (s === null) throw new Error("useSpellBrowse fetched without enabled sources");
      return fetchPage(s, ruleset.value, campaign.activeCampaignId, effective.value, offset);
    },
    enabled: () => slugs.value !== null,
  });
  const { first } = browse;
  const total = computed(() => first.value?.total ?? 0);

  // The whole scope, for "12 of 400": unfiltered it is the total itself, so it
  // is only asked for while something is filtering.
  const filtered = computed(() => isFiltered(effective.value));
  const scope = useQuery({
    queryKey: computed(() => ["spells", "browse-scope", slugs.value, ruleset.value, campaign.activeCampaignId] as const),
    queryFn: () => {
      const s = slugs.value;
      if (s === null) throw new Error("useSpellBrowse fetched without enabled sources");
      return fetchPage(s, ruleset.value, campaign.activeCampaignId, NO_FILTERS, 0, 1);
    },
    enabled: () => filtered.value && slugs.value !== null,
    staleTime: Infinity,
  });

  return {
    rows: browse.rows,
    total,
    /** Every spell in scope, filters aside; the filtered total until that count lands. */
    scopeTotal: computed(() => (filtered.value ? scope.data.value?.total : undefined) ?? total.value),
    /** Own, non-shared rows matching the filters (whole result, not just loaded). */
    selectableIds: computed<string[]>(() => first.value?.selectable_ids ?? []),
    /** False while page 1 of the current filters is still loading. */
    ready: browse.ready,
    hasNextPage: browse.hasNextPage,
    isFetchingNextPage: browse.isFetchingNextPage,
    fetchNextPage: browse.fetchNextPage,
    isLoading: computed(() => browse.isLoading.value || slugs.value === null),
    error: browse.error,
  };
}
