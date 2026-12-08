import { computed } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { CHARACTER_ACQUAINTANCES_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";

export interface CharacterAcquaintance {
  id: string;
  npc_id: string;
  party_member_id: string;
}

/**
 * Who knows which party member's name (#1419), for the active campaign. A character learns a name when it is said in
 * their hearing at the AI table (the server records that), or because the DM marked it here in prep. Only the DM reads
 * the table, and the campaign doorbell keeps it fresh, so nothing polls.
 */
export function useCharacterAcquaintances() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [CHARACTER_ACQUAINTANCES_KEY, campaignId.value] as const),
    queryFn: async ({ queryKey: [, id] }): Promise<CharacterAcquaintance[]> => {
      if (!id) throw new Error("useCharacterAcquaintances fetched without a campaign");
      const { data, error } = await supabase
        .from("character_acquaintances")
        .select("id, npc_id, party_member_id")
        .eq("campaign_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: () => !!campaignId.value,
  });
}

/** Marks that a character knows a party member's name. The author comes from the session (column default). */
export function useAddAcquaintance() {
  const qc = useQueryClient();
  const campaign = useCampaignStore();
  return useMutation({
    mutationFn: async ({ npcId, partyMemberId }: { npcId: string; partyMemberId: string }): Promise<void> => {
      const campaignId = campaign.activeCampaignId;
      if (campaignId === null) throw new Error("useAddAcquaintance wrote without a campaign");
      const { error } = await supabase.from("character_acquaintances").insert({ campaign_id: campaignId, npc_id: npcId, party_member_id: partyMemberId });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [CHARACTER_ACQUAINTANCES_KEY] }),
  });
}

/** Takes the mark away: the character no longer knows the name until it is said again. */
export function useRemoveAcquaintance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await supabase.from("character_acquaintances").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [CHARACTER_ACQUAINTANCES_KEY] }),
  });
}
