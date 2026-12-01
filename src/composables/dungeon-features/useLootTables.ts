import { entryIdOf } from "@/lib/itemRef";
import { computed, toValue, type Ref, type MaybeRefOrGetter } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { campaignScopeFilter, ownerKnownFor } from "@/composables/campaign/campaignLibraryScope";
import type { LootTable, LootTableInsert, LootTableUpdate } from "@/types/lootTable.types";

const QUERY_KEY = "loot_tables";

async function fetchLootTables(campaignId: string | null, ownerId: string | null): Promise<LootTable[]> {
  let q = supabase.from("loot_tables").select("*").order("name", { ascending: true });
  const user = getCurrentUser();
  if (!user) throw new Error("loot tables read without a signed-in user");
  q = q.or(campaignScopeFilter(campaignId, user.id, ownerId));
  const { data, error } = await q
    .overrideTypes<LootTable[], { merge: false }>();
  if (error) throw error;
  return data ?? [];
}

async function fetchLootTable(id: string): Promise<LootTable> {
  const { data, error } = await supabase.from("loot_tables").select("*").eq("id", id).single()
    .overrideTypes<LootTable, { merge: false }>();
  if (error) throw error;
  return data;
}

async function createLootTable(table: LootTableInsert): Promise<LootTable> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("loot_tables")
    .insert({ ...table, user_id: user!.id })
    .select()
    .single()
    .overrideTypes<LootTable, { merge: false }>();
  if (error) throw error;
  return data;
}

async function updateLootTable(id: string, update: LootTableUpdate): Promise<LootTable> {
  const { data, error } = await supabase
    .from("loot_tables")
    .update(update)
    .eq("id", id)
    .select()
    .single()
    .overrideTypes<LootTable, { merge: false }>();
  if (error) throw error;
  return data;
}

async function deleteLootTable(id: string): Promise<void> {
  const { error } = await supabase.from("loot_tables").delete().eq("id", id);
  if (error) throw error;
}

// ── Composables ─────────────────────────────────────────────────────────────

export function useLootTables() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, campaignId.value, campaign.activeCampaign?.user_id ?? null] as const),
    queryFn: ({ queryKey: [, cid, ownerId] }) => fetchLootTables(cid, ownerId),
    // The owner is in the key: wait for the campaign row rather than read twice.
    enabled: () => ownerKnownFor(campaign.activeCampaign, campaignId.value),
    staleTime: 30_000,
  });
}

export function useLootTable(id: Ref<string>) {
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, id.value] as const),
    queryFn: ({ queryKey: [, tid] }) => fetchLootTable(tid),
    enabled: () => !!id.value,
  });
}

export function useCreateLootTable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createLootTable,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdateLootTable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: LootTableUpdate }) => updateLootTable(id, update),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, id] });
    },
  });
}

export function useDeleteLootTable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteLootTable,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

/** Returns loot tables whose entries include a given item. */
export function useLootTablesByItem(itemId: MaybeRefOrGetter<string>) {
  const { data: tables } = useLootTables();
  return computed(() => {
    const id = toValue(itemId);
    if (!id) return [] as LootTable[];
    return (tables.value ?? []).filter((t) =>
      t.entries.some((e) => e.item_id !== undefined && e.item_id !== null && entryIdOf(e.item_id) === id),
    );
  });
}

/** Returns loot tables that reference a given monster in their monster_ids array. */
export function useMonsterLootTables(monsterId: MaybeRefOrGetter<string>) {
  const { data: tables } = useLootTables();
  return computed(() => {
    const id = toValue(monsterId);
    if (!id) return [] as LootTable[];
    return (tables.value ?? []).filter((t) => t.monster_ids?.includes(id));
  });
}
