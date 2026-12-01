import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { computed, watch } from "vue";
import type { Ref } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import { supabase, getCurrentUser } from "@/lib/supabase";
import type { Item } from "@/types/item.types";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { normalizeLibraryItem } from "@/lib/items/normalizeLibraryItem";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { isUuid } from "@/lib/library/contentIdentity";
import { inventoryItemRef } from "@/lib/itemRef";
import { heldItem } from "@/rules/items/heldItem";
import type { ItemRefColumns } from "@/lib/itemRef";

export interface StoreItem extends ItemRefColumns {
  id: string;
  user_id: string;
  location_id: string;
  price_override: string | null;
  visible: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  item: Item;
}

/** The player-facing shape: `item` is resolved from the player-visible
 *  projection rather than an embedded RLS join (players cannot read `items`
 *  directly — see {@link usePlayerItemProjection}), so it can genuinely be
 *  absent (row not yet reflected in the projection cache). `null` is a real,
 *  renderable state — not "still loading". */
export type PlayerStoreItem = Omit<StoreItem, "item"> & { item: Item | null };

export interface StoreItemInsert extends ItemRefColumns {
  location_id: string;
  price_override?: string | null;
  visible?: boolean;
  sort_order?: number;
}

export interface StoreItemUpdate {
  price_override?: string | null;
  visible?: boolean;
  sort_order?: number;
}

const QUERY_KEY = "store-items";

/** Raw shape of a `store_items` row selected with both possible embeds — see
 *  {@link resolveStoreItemRow}. Supabase resolves an embed to `null` when its
 *  own FK column is null, so a vault-referenced row's `library_item` is null
 *  and vice versa; never both populated (the DB check constraint forbids it). */
export interface RawStoreItemRow extends ItemRefColumns {
  [key: string]: unknown;
  item: Item | null;
  library_item: Record<string, unknown> | null;
  /** The base the entry is stocked on (#1359); null for an entry with none. */
  base_item: Record<string, unknown> | null;
}

/** A joined `items(*)` embed can only ever resolve a vault reference —
 *  `library_items` is a different table PostgREST has to be told about
 *  separately (#819). Embedding both and merging here means a shop can stock
 *  library content without a second round-trip per row. Exported for testing. */
export function resolveStoreItemRow(row: RawStoreItemRow): StoreItem {
  const { library_item, base_item, ...rest } = row;
  const entry = rest.item ?? (library_item ? normalizeLibraryItem(library_item) : null);
  // On a base the ware is the composed item (its name, price and weight), under the whole reference as its id.
  const item = entry && base_item ? heldItem(entry, normalizeLibraryItem(base_item)) : entry;
  return { ...rest, item } as StoreItem;
}

// `store_items` has two foreign keys to `library_items` (the entry and its base), so each embed names its column.
const STORE_ITEM_SELECT =
  "*, item:items(*), library_item:library_items!library_item_id(*), base_item:library_items!base_library_item_id(*)";

async function fetchStoreItems(locationId: string): Promise<StoreItem[]> {
  const { data, error } = await supabase
    .from("store_items")
    .select(STORE_ITEM_SELECT)
    .eq("location_id", locationId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return (data as unknown as RawStoreItemRow[]).map(resolveStoreItemRow);
}

/** The wares of one store this character may see, no `item:items(*)` embed: the embed is dead weight for a player
 *  (RLS blocks the joined `items` read, so it always comes back null; see the projection note on
 *  {@link useSharedStoreItems}). `get_player_store_items` answers for the character (a DM at the AI table names theirs)
 *  across the campaign's stores; this picks the one store. */
async function fetchStoreItemRows(
  campaignId: string,
  locationId: string,
  playAs: string | null,
): Promise<Omit<StoreItem, "item">[]> {
  const { data, error } = await supabase.rpc("get_player_store_items", {
    p_campaign_id: campaignId,
    p_play_as_member_id: playAs ?? undefined,
  }).overrideTypes<Omit<StoreItem, "item">[], { merge: false }>();
  if (error) throw error;
  return data.filter((row) => row.location_id === locationId);
}

async function addStoreItem(insert: StoreItemInsert): Promise<StoreItem> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("store_items")
    .insert({ ...insert, user_id: user!.id })
    .select(STORE_ITEM_SELECT)
    .single();
  if (error) throw error;
  return resolveStoreItemRow(data as unknown as RawStoreItemRow);
}

async function updateStoreItem(id: string, update: StoreItemUpdate): Promise<StoreItem> {
  const { data, error } = await supabase
    .from("store_items")
    .update(update)
    .eq("id", id)
    .select(STORE_ITEM_SELECT)
    .single();
  if (error) throw error;
  return resolveStoreItemRow(data as unknown as RawStoreItemRow);
}

async function removeStoreItem(id: string): Promise<void> {
  const { error } = await supabase.from("store_items").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Every store row in a set of locations, in one query (#764).
 *
 * `useStoreItems` is per-location, which is right for a shop's own page and
 * useless for a dashboard card that has to say something about *all* of them —
 * one query per store would be a request per shop in the campaign.
 *
 * `store_items` carries no `campaign_id`, only `location_id`, so the caller
 * supplies the ids it cares about (the campaign's store-type locations) and
 * this fetches their rows in a single `in` filter. RLS still scopes the read to
 * the owner, so a bad id list leaks nothing — it just returns fewer rows.
 *
 * Deliberately selects no embedded `item`: the dashboard counts stock and asks
 * whether any of it is visible, and joining the whole item row for a count is
 * the kind of query that is invisible in a fixture campaign and expensive in a
 * real one.
 */
export function useStoreStockCounts(locationIds: Ref<readonly string[]>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, "stock-counts", [...locationIds.value].sort()] as const),
    queryFn: async ({ queryKey: [, , ids] }): Promise<StoreStockRow[]> => {
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from("store_items")
        .select("location_id, visible")
        .in("location_id", [...ids]);
      if (error) throw error;
      return data as StoreStockRow[];
    },
    enabled: () => locationIds.value.length > 0,
  });
}

/** The two columns `useStoreStockCounts` actually reads. */
export interface StoreStockRow {
  location_id: string;
  visible: boolean;
}

export function useStoreItems(locationId: Ref<string | undefined>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, locationId.value] as const),
    queryFn: ({ queryKey: [, id] }) => {
      if (id === undefined) throw new Error("useStoreItems fetched without a location");
      return fetchStoreItems(id);
    },
    enabled: () => !!locationId.value,
  });
}

/**
 * Player-facing store wares. The rows come from `get_player_store_items`, which
 * answers for the character (a DM at the AI table names theirs); the embedded `items`
 * resource used by {@link useStoreItems} is RLS-blocked for players — the
 * join comes back null (migration 20260711000014 dropped the player select
 * policies on `items`). So this fetches the bare rows and resolves each
 * `item_id` against {@link usePlayerItemProjection} instead, which shares its
 * DM-playing branch (full owned catalog) and real-player projection. A library
 * ware (a text id) is public and is read by id instead; only a DM's own ware (a
 * uuid) depends on the projection, which is why only uuids drive the refetch below.
 *
 * A row's item can resolve to `null` only while the two caches disagree, and
 * that gap has to be closed rather than merely rendered: the row list obeys the
 * 60s default and refetches whenever the panel remounts, while the projection
 * is `staleTime: Infinity` and, for a player, is never invalidated at all
 * (`items` realtime events are owner-RLS-gated, and `store_items` carries no
 * `campaign_id`, so it is not on the campaign live-sync channel). So a DM who
 * reveals a shop mid-session hands every already-open player a full ware list
 * resolved against a projection snapshot from page load: the rows appear, and
 * every ware nobody in the party already owns reads "Unknown item" until a hard
 * reload. That was the bug; the placeholder was covering it, not reporting it.
 *
 * `store_items` RLS and the projection's store branch are the same predicate
 * (`private.can_see_shared_store` vs. the `exists` in `get_player_visible_items`
 * — compare 20260612000001 and 20260819231506), so a row the player can read
 * always *has* a resolvable item. An unresolved row therefore means the
 * snapshot is behind, never that the item is withheld, and the honest response
 * is to go and get it. The placeholder stays for the moment in flight.
 */
export function useSharedStoreItems(locationId: Ref<string | undefined>) {
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const rowsQuery = useQuery({
    queryKey: computed(() => [QUERY_KEY, locationId.value, "shared", campaign.activeCampaignId, tableUi.playingAsMemberId] as const),
    queryFn: ({ queryKey: [, id, , cid, playAs] }) => {
      if (id === undefined) throw new Error("useSharedStoreItems fetched without a location");
      if (cid === null) throw new Error("useSharedStoreItems fetched without a campaign");
      return fetchStoreItemRows(cid, id, playAs);
    },
    enabled: () => !!locationId.value && !!campaign.activeCampaignId,
  });
  const { data: projection, isLoading: projectionLoading, refetch: refetchVisibleItems } =
    usePlayerItemProjection();
  // A library ware is public and read by id; a DM's own ware (a uuid) can only
  // come through the projection (#972: never the whole catalogue).
  const { items: resolvedItems, isLoading: refsLoading } = useStoredItemRefs(
    () => (rowsQuery.data.value ?? []).map((row) => inventoryItemRef(row)),
    projection,
  );
  const itemsLoading = computed(() => projectionLoading.value || refsLoading.value);

  const data = computed<PlayerStoreItem[] | undefined>(() => {
    const rows = rowsQuery.data.value;
    if (!rows) return undefined;
    const byId = new Map(resolvedItems.value.map((item) => [item.id, item]));
    return rows.map((row) => {
      const ref = inventoryItemRef(row);
      return { ...row, item: (ref ? byId.get(ref) : undefined) ?? null };
    });
  });
  const isLoading = computed(() => rowsQuery.isLoading.value || itemsLoading.value);

  // A row with neither column set has no catalogue entry to resolve at all —
  // never a case the projection could help with, so it's excluded here rather
  // than driving a refetch that can never satisfy it.
  const unresolved = computed(() =>
    (data.value ?? [])
      .filter((row) => !row.item)
      .map((row) => inventoryItemRef(row))
      .filter((id): id is string => id !== null && isUuid(id)),
  );

  // Ask once per item id, not once per unresolved render. The refetch is not
  // guaranteed to resolve a given id — an item the projection withholds stays
  // absent no matter how often it is fetched — and without this set that item
  // would drive a refetch loop for as long as the panel is open.
  const requested = new Set<string>();
  watch(
    [unresolved, itemsLoading],
    ([ids, loading]) => {
      if (loading) return;
      const fresh = ids.filter((id) => !requested.has(id));
      if (fresh.length === 0) return;
      for (const id of fresh) requested.add(id);
      void refetchVisibleItems();
    },
    { immediate: true },
  );

  return { ...rowsQuery, data, isLoading };
}

export function useAddStoreItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addStoreItem,
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, vars.location_id] });
    },
  });
}

/**
 * Bulk insert in a single request. Quick-fill previously fired one POST per
 * item (up to 99 concurrent), which jammed the connection pool and timed out
 * the store query. Duplicates are silently skipped via the unique constraint
 * on (location_id, item_id, library_item_id, base_library_item_id), which
 * treats nulls as equal, so filling against a stale view is harmless for a
 * vault item and a library one alike, and one entry on two bases stocks twice.
 */
async function addStoreItems(inserts: StoreItemInsert[]): Promise<void> {
  const user = getCurrentUser();
  const rows = inserts.map((i) => ({ ...i, user_id: user!.id }));
  const { error } = await supabase
    .from("store_items")
    .upsert(rows, { onConflict: "location_id,item_id,library_item_id,base_library_item_id", ignoreDuplicates: true });
  if (error) throw error;
}

export function useAddStoreItems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addStoreItems,
    onSuccess: (_data, vars) => {
      if (vars.length > 0) {
        queryClient.invalidateQueries({ queryKey: [QUERY_KEY, vars[0].location_id] });
      }
    },
  });
}

export function useUpdateStoreItem(locationId: Ref<string | undefined>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: StoreItemUpdate }) =>
      updateStoreItem(id, update),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, locationId.value] });
    },
  });
}

export function useRemoveStoreItem(locationId: Ref<string | undefined>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeStoreItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, locationId.value] });
    },
  });
}
