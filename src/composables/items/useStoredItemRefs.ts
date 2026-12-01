import { computed, toValue } from "vue";
import type { MaybeRefOrGetter, Ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { splitItemRef } from "@/lib/itemRef";
import { isUuid } from "@/lib/library/contentIdentity";
import { composeHeld, rowIdsOf } from "@/rules/items/heldItem";
import { normalizeLibraryItem } from "@/lib/items/normalizeLibraryItem";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import type { Item } from "@/types/item.types";

/** Library ids in `ids` that `known` cannot resolve, sorted so the query key is stable. */
export function missingLibraryIds(ids: readonly (string | null)[], known: ReadonlySet<string>): string[] {
  const missing = new Set<string>();
  for (const id of rowIdsOf(ids.filter((id): id is string => id !== null))) {
    if (!isUuid(id) && !known.has(id)) missing.add(id);
  }
  return [...missing].sort();
}

/**
 * Resolve item ids a record *stored* (encounter loot, a downtime reward, an item
 * someone carries) to rows.
 *
 * A stored reference is either an own-item uuid or a text `library_items` id, and
 * it must keep resolving after the campaign disables the book it came from or
 * switches edition: only pickers respect enabled sources and the table's edition
 * (#961). The item hooks' `resolvable` list already keeps own rows of any edition;
 * library ids it cannot resolve are fetched straight from `library_items` here
 * instead of being silently dropped from the screen.
 */
export function useStoredItemRefs(
  ids: MaybeRefOrGetter<readonly (string | null)[]>,
  /** The list the caller already holds: an item hook's `resolvable`, never its
   *  browse `data`. Without one, exactly the named ids are read ({@link useItemsByIds}),
   *  never the whole catalogue (#972). Player surfaces pass their own gated
   *  projection. With a source, library ids the list lacks are still fetched:
   *  shared content is public, so naming it hides nothing, and a player's
   *  vault-item gate is unaffected (uuids are never fetched). */
  source?: Ref<Item[] | undefined>,
) {
  // Called unconditionally (a composable); with a source it is disabled and sends nothing.
  const byIds = useItemsByIds(ids, () => ({ enabled: source === undefined }));
  const items = source ?? computed<Item[]>(() => [...byIds.data.value.values()]);

  const known = computed(() => new Set((items.value ?? []).map((i) => i.id)));
  const missing = computed(() => missingLibraryIds(toValue(ids), known.value));

  const fetched = useQuery({
    queryKey: computed(() => ["resolved-library-items", missing.value] as const),
    queryFn: async ({ queryKey: [, wanted] }) => {
      const { data, error } = await supabase.from("library_items").select("*").in("id", wanted);
      if (error) throw error;
      return (data ?? []).map(normalizeLibraryItem);
    },
    // The DM path already read every named id (library ones included) by id.
    enabled: () => source !== undefined && items.value !== undefined && missing.value.length > 0,
    staleTime: Infinity,
  });

  /** Every item the ids can currently be resolved to, own and library alike, with each entry on a base composed under its reference. */
  const resolved = computed<Item[]>(() => {
    const rows = [...(items.value ?? []), ...(fetched.data.value ?? [])];
    const onBases = toValue(ids).filter((id): id is string => id !== null && splitItemRef(id).baseId !== null);
    if (onBases.length === 0) return rows;
    const byId = new Map(rows.map((i) => [i.id, i]));
    // Without a source the rows are composed already (`useItemsByIds`), so only references not yet there are added.
    return [...rows, ...composeHeld([...new Set(onBases)].filter((ref) => !byId.has(ref)), byId)];
  });

  function find(id: string): Item | undefined {
    return resolved.value.find((i) => i.id === id);
  }

  /** True while a read for a named id is in flight, so a caller can hold its placeholder. */
  const isLoading = computed(() => byIds.isLoading.value || fetched.isLoading.value);

  /** True when a read failed: `isLoading` is false then too, and the rows are missing for a reason other than not existing. */
  const isError = computed(() => byIds.isError.value || fetched.isError.value);

  return { items: resolved, find, isLoading, isError };
}
