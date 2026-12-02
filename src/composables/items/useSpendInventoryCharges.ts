import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { PARTY_INVENTORY_QUERY_KEY } from "@/composables/items/usePartyInventory";
import type { PartyInventoryItem } from "@/types/inventory.types";

// Its own module, not usePartyInventory: only the item panel spends charges, and usePartyInventory is read at every boot (#1403).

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
      queryClient.setQueryData<PartyInventoryItem[]>([PARTY_INVENTORY_QUERY_KEY, campaign.activeCampaignId], (old) =>
        old ? old.map((item) => (item.id === id ? { ...item, current_charges: to } : item)) : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [PARTY_INVENTORY_QUERY_KEY] }),
  });
}

