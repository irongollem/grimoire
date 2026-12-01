import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { LEVEL_GRANTS_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";

/**
 * The DM's levels (#1298): a level is handed out through a definer RPC, never by writing `unspent_levels` (it is
 * derived from `level_grants`), and a level not yet spent can be taken back. Every write refreshes the party lists and
 * the history; the table also rings its character, so another open tab follows.
 */

const HISTORY_SIZE = 12;

function useRefreshAfterGrant() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["party"] }),
      queryClient.invalidateQueries({ queryKey: ["my-characters"] }),
      queryClient.invalidateQueries({ queryKey: [LEVEL_GRANTS_KEY] }),
    ]);
  };
}

/** Give one character `count` levels to spend (default one). */
export function useGrantLevels() {
  const refresh = useRefreshAfterGrant();
  return useMutation({
    mutationFn: async (input: { memberId: string; count?: number }): Promise<void> => {
      const { error } = await supabase.rpc("grant_levels", { p_member_id: input.memberId, p_count: input.count ?? 1 });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** Give every character of the campaign one level; resolves to how many were given a level. */
export function useGrantLevelToParty() {
  const refresh = useRefreshAfterGrant();
  return useMutation({
    mutationFn: async (campaignId: string): Promise<number> => {
      const { data, error } = await supabase.rpc("grant_level_to_party", { p_campaign_id: campaignId });
      if (error) throw error;
      return data;
    },
    onSuccess: refresh,
  });
}

/** Take back the newest level a character holds and has not spent. A spent level stays. */
export function useTakeBackLevel() {
  const refresh = useRefreshAfterGrant();
  return useMutation({
    mutationFn: async (memberId: string): Promise<void> => {
      const { error } = await supabase.rpc("take_back_level", { p_member_id: memberId });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

/** One line of the DM's history: who was given a level, when, and whether it was taken back. */
export interface LevelGrantEvent {
  id: string;
  memberId: string;
  memberName: string;
  grantedAt: string;
  takenBack: boolean;
}

/**
 * The last levels the DM handed out in the active campaign, newest first. Scoped to the campaign in the query (a
 * grant row reads through its character, so the campaign is the character's). Enabled for the DM only.
 */
export function useCampaignLevelGrants(enabled?: MaybeRefOrGetter<boolean>) {
  const campaign = useCampaignStore();
  return useQuery({
    queryKey: computed(() => [LEVEL_GRANTS_KEY, "recent", campaign.activeCampaignId]),
    enabled: computed(() => !!campaign.activeCampaignId && (enabled === undefined || toValue(enabled))),
    queryFn: async (): Promise<LevelGrantEvent[]> => {
      const campaignId = campaign.activeCampaignId;
      if (!campaignId) return [];
      const { data, error } = await supabase
        .from("level_grants")
        .select("id, party_member_id, created_at, taken_back_at, party_members!inner(id, name, campaign_id)")
        .eq("source", "dm")
        .eq("party_members.campaign_id", campaignId)
        .order("created_at", { ascending: false })
        .limit(HISTORY_SIZE);
      if (error) throw error;
      return data.map((row) => ({
        id: row.id,
        memberId: row.party_member_id,
        memberName: row.party_members.name,
        grantedAt: row.created_at,
        takenBack: row.taken_back_at !== null,
      }));
    },
  });
}
