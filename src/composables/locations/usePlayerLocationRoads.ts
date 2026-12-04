import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { LOCATION_ROADS_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";
import { usePreviewMemberId } from "@/composables/kinship/usePlayerKin";
import { roadFromRow, type DistanceUnit, type Going, type Road } from "@/lib/travel/roads";

interface PlayerRoadRow {
  id: string;
  from_location_id: string;
  to_location_id: string;
  distance: number | string | null;
  hours: number | string | null;
  unit: DistanceUnit;
  name: string;
  going: Going;
  terrain: string | null;
}

/**
 * The roads a player knows (`get_player_roads`, #1222): a road is known when both of its places are shown to
 * them. The DM's encounter table never travels, so `roll_table_id` is null. A DM playing a player passes the
 * played character, as the other player reads do. Filed under the roads root, so the `location_roads` ring
 * refreshes it with the DM's own read.
 */
export function usePlayerLocationRoads() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const previewMemberId = usePreviewMemberId();
  return useQuery({
    queryKey: computed(() => [LOCATION_ROADS_KEY, "player", campaignId.value, previewMemberId.value] as const),
    queryFn: async ({ queryKey: [, , cid, previewId] }): Promise<Road[]> => {
      if (cid === null) throw new Error("usePlayerLocationRoads fetched without a campaign");
      const { data, error } = await supabase.rpc("get_player_roads", { p_campaign_id: cid, p_play_as_member_id: previewId ?? undefined });
      if (error) throw error;
      // The reader never sees a road's encounter table, and a row without its going's one measure is no road.
      return (data as PlayerRoadRow[]).flatMap((row) => {
        const road = roadFromRow({ ...row, terrain: typeof row.terrain === "string" ? row.terrain : "road", roll_table_id: null });
        return road === null ? [] : [road];
      });
    },
    enabled: computed(() => !!campaignId.value),
  });
}
