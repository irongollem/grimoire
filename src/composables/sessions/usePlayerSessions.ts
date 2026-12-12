import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import type { PlayerSessionLabel } from "@/types/session.types";

/**
 * Every session of the campaign, planned ones included, as players may read it: id, number, title, dates and the
 * plan (time, length, status, the note), never the DM's row. Feed it to `pickNextSession` and friends in
 * `lib/sessions/sessionSchedule.ts`, which pick the planned ones out. Refreshed by the `campaign_sessions` doorbell.
 * `enabled` lets a caller that needs the labels only sometimes skip the read.
 */
export function usePlayerSessions(enabled: () => boolean = () => true) {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => ["player-sessions", campaign.activeCampaignId] as const),
    queryFn: async ({ queryKey: [, cid] }): Promise<PlayerSessionLabel[]> => {
      if (cid === null) throw new Error("usePlayerSessions fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_sessions", { p_campaign_id: cid });
      if (error) throw error;
      return data as PlayerSessionLabel[];
    },
    enabled: () => !!campaign.activeCampaignId && enabled(),
  });
}
