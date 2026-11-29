import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { REVEALS_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";

/** The `reveals` root rings (SIGNAL_KEYS), so a reveal refreshes this without a poll. */
export const MY_DISCOVERIES_KEY = REVEALS_KEY;

export interface Discovery {
  kind: "npc" | "location";
  entity_id: string;
  discovered_at: string;
}

/**
 * The people and places revealed to the caller's seated character, each with the
 * moment it was revealed (`get_my_discoveries`). One request; it is what the
 * People and Atlas unread dots are judged from. Empty for the DM.
 */
export function useMyDiscoveries() {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => [MY_DISCOVERIES_KEY, "mine", campaign.activeCampaignId] as const),
    queryFn: async ({ queryKey: [, , cid] }) => {
      if (!cid) throw new Error("useMyDiscoveries fetched without a campaign — enabled guarantees it's set");
      const { data, error } = await supabase.rpc("get_my_discoveries", { p_campaign_id: cid });
      if (error) throw error;
      return (data ?? []) as Discovery[];
    },
    enabled: () => !!campaign.activeCampaignId,
  });
}
