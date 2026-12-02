import { computed } from "vue";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { useToast } from "@/composables/useToast";
import { persistReorder } from "@/lib/reorder";
import { itemRefColumns } from "@/lib/itemRef";
import type { PartyInventoryItem, PartyInventoryInsert, PartyInventoryUpdate } from "@/types/inventory.types";

const QUERY_KEY = "party-inventory";

async function fetchInventory(campaignId: string): Promise<PartyInventoryItem[]> {
  const { data, error } = await supabase
    .from("party_inventory")
    .select("*")
    .eq("campaign_id", campaignId)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return data as PartyInventoryItem[];
}

async function addItem(item: PartyInventoryInsert): Promise<PartyInventoryItem> {
  const user = getCurrentUser();
  const { data, error } = await supabase
    .from("party_inventory")
    .insert({ ...item, user_id: user!.id })
    .select()
    .single();
  if (error) throw error;
  return data as PartyInventoryItem;
}

async function updateItem(id: string, update: PartyInventoryUpdate): Promise<PartyInventoryItem> {
  const { data, error } = await supabase
    .from("party_inventory")
    .update(update)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as PartyInventoryItem;
}

async function removeItem(id: string): Promise<void> {
  const { error } = await supabase.from("party_inventory").delete().eq("id", id);
  if (error) throw error;
}

export function usePartyInventory() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [QUERY_KEY, campaignId.value] as const),
    queryFn: ({ queryKey: [, cid] }) => {
      if (cid === null) throw new Error("usePartyInventory fetched without a campaign");
      return fetchInventory(cid);
    },
    enabled: () => !!campaignId.value,
  });
}

export function useAddInventoryItem() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  const toast = useToast();
  return useMutation({
    mutationFn: (item: Omit<PartyInventoryInsert, "campaign_id">) =>
      addItem({ ...item, campaign_id: campaign.activeCampaignId! }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
    onError: (e) => toast.error(toast.fromError(e, "Couldn't add the item to your inventory.")),
  });
}

async function addItems(items: PartyInventoryInsert[]): Promise<void> {
  const user = getCurrentUser();
  const { error } = await supabase
    .from("party_inventory")
    .insert(items.map((i) => ({ ...i, user_id: user!.id })));
  if (error) throw error;
}

export function useAddInventoryItems() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: (items: Omit<PartyInventoryInsert, "campaign_id">[]) =>
      addItems(items.map((i) => ({ ...i, campaign_id: campaign.activeCampaignId! }))),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useUpdateInventoryItem() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: PartyInventoryUpdate }) =>
      updateItem(id, update),
    onMutate: async ({ id, update }) => {
      const qk = [QUERY_KEY, campaign.activeCampaignId];
      await queryClient.cancelQueries({ queryKey: qk });
      const previous = queryClient.getQueryData<PartyInventoryItem[]>(qk);
      queryClient.setQueryData<PartyInventoryItem[]>(qk, (old) =>
        old ? old.map(item => item.id === id ? { ...item, ...update } : item) : old,
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData([QUERY_KEY, campaign.activeCampaignId], ctx.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

/**
 * Spend charges as a compare-and-set: write `to` only while the row still holds `from` (null is "full"). A plain write of an absolute
 * count from one screen's copy overwrites a spend made on another device; this one changes no row instead, and says so.
 */
async function spendCharges(id: string, from: number | null, to: number): Promise<boolean> {
  const base = supabase.from("party_inventory").update({ current_charges: to }).eq("id", id);
  const { data, error } = await (from === null ? base.is("current_charges", null) : base.eq("current_charges", from)).select("id");
  if (error) throw error;
  return data.length > 0;
}

/** Resolves true when the charges were spent, false when they had moved elsewhere (the row is re-read either way). */
export function useSpendInventoryCharges() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: ({ id, from, to }: { id: string; from: number | null; to: number }) => spendCharges(id, from, to),
    onSuccess: (changed, { id, to }) => {
      if (!changed) return;
      queryClient.setQueryData<PartyInventoryItem[]>([QUERY_KEY, campaign.activeCampaignId], (old) =>
        old ? old.map((item) => (item.id === id ? { ...item, current_charges: to } : item)) : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useRemoveInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeItem,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}

export function useLinkInventoryCatalogueItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ inventoryId, campaignId, catalogueId }: {
      inventoryId: string;
      campaignId: string;
      catalogueId: string;
    }): Promise<PartyInventoryItem> => {
      if (!catalogueId.trim()) throw new Error("Choose a catalogue item to link.");
      // Only the references change. A concurrent link wins over stale UI.
      const { data, error } = await supabase
        .from("party_inventory")
        .update(itemRefColumns(catalogueId))
        .eq("campaign_id", campaignId)
        .eq("id", inventoryId)
        .is("item_id", null)
        .is("library_item_id", null)
        .select()
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This inventory item is already linked or is no longer available.");
      return data as PartyInventoryItem;
    },
    onSettled: (_data, _error, { campaignId }) =>
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY, campaignId] }),
  });
}

export function useReorderInventoryItems() {
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async (updates: Array<{ id: string; sort_order: number }>) => {
      await persistReorder("reorder_party_inventory", updates);
    },
    onMutate: async (updates) => {
      const qk = [QUERY_KEY, campaign.activeCampaignId];
      await queryClient.cancelQueries({ queryKey: qk });
      const previous = queryClient.getQueryData<PartyInventoryItem[]>(qk);
      queryClient.setQueryData<PartyInventoryItem[]>(qk, (old) => {
        if (!old) return old;
        const orderMap = new Map(updates.map(u => [u.id, u.sort_order]));
        return old
          .map(item => orderMap.has(item.id) ? { ...item, sort_order: orderMap.get(item.id)! } : item)
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      });
      return { previous };
    },
    onError: (_e, _u, ctx) => {
      if (ctx?.previous) queryClient.setQueryData([QUERY_KEY, campaign.activeCampaignId], ctx.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
  });
}
