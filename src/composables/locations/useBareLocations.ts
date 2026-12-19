import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import type { BareLocationCandidate } from "@/lib/dashboard/bareRecords";
import { useCampaignStore } from "@/stores/campaign";

/**
 * The campaign's places with the fields that say whether anything is written
 * about them. A query of its own because the flat Atlas read is slim and leaves
 * out `description`. The key sits under `locations`, so the doorbell refreshes it.
 */
export function useBareLocationCandidates() {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => ["locations", "bare", campaign.activeCampaignId] as const),
    queryFn: async ({ queryKey: [, , campaignId] }): Promise<BareLocationCandidate[]> => {
      if (!campaignId) throw new Error("useBareLocationCandidates fetched without a campaign");
      return fetchAllRows<BareLocationCandidate>((from, to) =>
        supabase
          .from("locations")
          .select("id, name, created_at, description, player_summary, image_url, map_url, map_layer_url, map_maker:map_recipe->>maker")
          .eq("campaign_id", campaignId)
          .order("id")
          .range(from, to),
      );
    },
    enabled: () => !!campaign.activeCampaignId,
  });
}
