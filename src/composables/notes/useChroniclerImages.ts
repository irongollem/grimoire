import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { storeToRefs } from "pinia";
import { supabase } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import type { ChroniclerImage } from "@/types/chronicler.types";

function queryKey(campaignId: string | null) {
  return ["chroniclerImages", campaignId];
}

export function useChroniclerImages() {
  const { activeCampaignId } = storeToRefs(useCampaignStore());

  return useQuery({
    queryKey: computed(() => queryKey(activeCampaignId.value)),
    enabled: computed(() => !!activeCampaignId.value),
    queryFn: async (): Promise<ChroniclerImage[]> => {
      const campaignId = activeCampaignId.value;
      if (campaignId === null) throw new Error("useChroniclerImages fetched without a campaign");
      const { data, error } = await supabase
        .from("chronicler_images")
        .select("*")
        .eq("campaign_id", campaignId)
        .eq("status", "ready")
        .order("created_at", { ascending: false });
      if (error) throw error;
      // A view marks every column nullable; `ChroniclerImage` puts back the ones the table declares not null.
      return (data ?? []) as ChroniclerImage[];
    },
  });
}
