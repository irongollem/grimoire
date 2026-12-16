import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { storeToRefs } from "pinia";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { useCampaignStore } from "@/stores/campaign";
import { campaignScopeFilter, ownerKnownFor } from "@/composables/campaign/campaignLibraryScope";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { mergeLibraryWithCustom } from "@/lib/library/libraryShadow";
import { hasBases, heldNames } from "@/rules/items/heldItem";
import type { ItemIndexEntry } from "@/types/item.types";
import type { RulesetKey } from "@/types/ruleset.types";

/** Prefix must not start with "library-items": that root is persisted wholesale (#972). */
const LIBRARY_INDEX_KEY = "library-item-index";
/** Shape segment of the persisted library half: an entry written by an older build
 *  lacks the fields added since (#972), so a new shape starts a new key. */
const INDEX_SHAPE = "v5";
// `worn_slot` is where the paper doll wears it (#1305). `bases` tells a picker an entry is chosen with a base (#1359). `cost` and `subtype` are shown in the store's add list and Card Forge; `tags` are matched by the inventory add box. `conceptual_key` is the concept every edition and book shares: a rolled shop's stock names its wares by it (#1449).
const INDEX_COLUMNS =
  "id, name, item_type, subtype, tags, rarity, cost, source, source_document_key, source_record_key, conceptual_key, image_url, ruleset, bases, worn_slot";
const CUSTOM_INDEX_COLUMNS = `${INDEX_COLUMNS}, campaign_id, user_id`;

type LibraryIndexRow = Omit<ItemIndexEntry, "is_shared" | "campaign_id" | "user_id">;
type CustomIndexRow = Omit<ItemIndexEntry, "is_shared">;

async function fetchLibraryIndex(enabledSlugs: string[], ruleset: RulesetKey): Promise<ItemIndexEntry[]> {
  // Membership: edition-neutral bundled gear plus the enabled books.
  const rows = await fetchAllRows((from, to) =>
    supabase
      .from("library_items")
      .select(INDEX_COLUMNS)
      .in("source_document_key", ["grimoire-bundled", ...enabledSlugs])
      .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  return (rows as LibraryIndexRow[]).map((row) => ({ ...row, is_shared: true, campaign_id: null, user_id: null }));
}

async function fetchCustomIndex(
  userId: string,
  campaignId: string | null,
  ownerId: string | null,
  ruleset: RulesetKey,
): Promise<ItemIndexEntry[]> {
  // Scoped here rather than left to RLS (a ceiling, not a filter). The scope and
  // edition filters are the ones `browse_items` applies to the browse list.
  // Co-DM (#590): any DM's campaign rows, plus the caller's and the owner's library.
  const { data, error } = await supabase
    .from("items")
    .select(CUSTOM_INDEX_COLUMNS)
    .or(campaignScopeFilter(campaignId, userId, ownerId))
    .or(`ruleset.is.null,ruleset.eq.${ruleset}`)
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as CustomIndexRow[]).map((row) => ({ ...row, is_shared: false }));
}

/** Shared-only choices for a grant that must still work when a player cannot read the DM's own items.
 * A private copy must never shadow the shared original here. */
export function useLibraryItemIndex(getOptions?: () => { enabled?: boolean }) {
  const { ruleset } = useTableRuleset();
  const { slugs: enabledSlugs, isLoading: sourcesLoading } = useLibrarySourceSlugs();

  const libraryQuery = useQuery({
    queryKey: computed(() => [LIBRARY_INDEX_KEY, INDEX_SHAPE, enabledSlugs.value, ruleset.value] as const),
    queryFn: ({ queryKey: [, , slugs, rs] }) => {
      if (slugs === null) throw new Error("useItemIndex library fetch ran without enabled sources");
      return fetchLibraryIndex(slugs, rs);
    },
    enabled: () => getOptions?.().enabled !== false && enabledSlugs.value !== null,
    staleTime: Infinity,
  });

  const isLoading = computed(() => sourcesLoading.value || libraryQuery.isLoading.value);
  return { data: libraryQuery.data, isLoading };
}

/**
 * What an item picker may offer, slim: the membership of the Vault page
 * (own rows of the table's edition in the active campaign scope, plus the library
 * rows the enabled books offer, an own row shadowing its library twin) as
 * slim rows. Pick a row, then read it with `useItemsByIds`.
 *
 * Library art is on `library_items.image_url` itself; nothing is stamped on here.
 */
export function useItemIndex(getOptions?: () => { enabled?: boolean }) {
  const isEnabled = () => getOptions?.().enabled !== false;
  const { activeCampaignId, activeCampaign } = storeToRefs(useCampaignStore());
  const { ruleset } = useTableRuleset();
  const libraryQuery = useLibraryItemIndex(getOptions);

  const customQuery = useQuery({
    queryKey: computed(() => ["items", "index", activeCampaignId.value, activeCampaign.value?.user_id ?? null, ruleset.value] as const),
    queryFn: ({ queryKey: [, , campaignId, ownerId, rs] }) => {
      const user = getCurrentUser();
      if (!user) throw new Error("Not authenticated");
      return fetchCustomIndex(user.id, campaignId, ownerId, rs);
    },
    // Own rows only exist for a signed-in caller; never fire the read to fail it.
    // The owner is in the key (#590): wait for the campaign row rather than read twice (#1138).
    enabled: () =>
      isEnabled() &&
      getCurrentUser() !== null &&
      (activeCampaignId.value === null || ownerKnownFor(activeCampaign.value, activeCampaignId.value)),
    staleTime: Infinity,
  });

  const data = computed<ItemIndexEntry[] | undefined>(() => {
    const custom = customQuery.data.value;
    if (!custom) return undefined;
    const library = libraryQuery.data.value ?? [];
    const nameOf = new Map(library.map((row) => [row.id, row.name]));
    return mergeLibraryWithCustom(library, custom).map((row) => (hasBases(row) ? { ...row, match_text: heldNames(row, (id) => nameOf.get(id)) } : row));
  });
  const isLoading = computed(
    () => customQuery.isLoading.value || libraryQuery.isLoading.value,
  );

  return { data, isLoading };
}
