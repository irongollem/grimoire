import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import type { BareNpcCandidate } from "@/lib/dashboard/bareRecords";
import { useCampaignStore } from "@/stores/campaign";

/**
 * The campaign's NPCs that could be bare: no stat block, portrait or linked
 * monster. Their prose is judged by `deriveBareRecords`; the NPC list read does
 * not carry it. The key sits under `npcs`, so the doorbell refreshes it.
 */
export function useBareNpcCandidates() {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => ["npcs", "bare", campaign.activeCampaignId] as const),
    queryFn: async ({ queryKey: [, , campaignId] }): Promise<BareNpcCandidate[]> => {
      if (!campaignId) throw new Error("useBareNpcCandidates fetched without a campaign");
      return fetchAllRows<BareNpcCandidate>((from, to) =>
        supabase
          .from("npcs")
          .select("id, name, created_at, appearance, personality, backstory")
          .eq("campaign_id", campaignId)
          .is("stat_block", null)
          .is("portrait_url", null)
          .is("linked_monster_id", null)
          .order("id")
          .range(from, to),
      );
    },
    enabled: () => !!campaign.activeCampaignId,
  });
}
