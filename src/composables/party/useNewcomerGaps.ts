import { computed } from "vue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { NEWCOMER_GAPS_KEY } from "@/lib/campaignLiveSync/registry";
import type { NewcomerGap } from "@/lib/party/newcomerGaps";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

/**
 * What each character at the table does not know that the rest of the party does (#1292 6e), for the DM.
 *
 * `get_newcomer_gaps` computes it on demand (nothing is stored), one call per character, so the answer is as
 * current as the last ring: the tables it reads ring `NEWCOMER_GAPS_KEY` (`NEWCOMER_GAP_SIGNALS`). DM only: a
 * player is refused by the database, so the query does not run for one. Keyed by character id; a character with
 * nothing missing is absent.
 */
export function useNewcomerGaps() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const party = useActiveParty();
  const memberIds = computed(() => (party.data.value ?? []).map((member) => member.id).sort());
  return useQuery({
    queryKey: computed(() => [NEWCOMER_GAPS_KEY, campaign.activeCampaignId, memberIds.value] as const),
    queryFn: async ({ queryKey: [, , ids] }) => {
      const entries = await Promise.all(
        ids.map(async (id) => {
          const { data, error } = await supabase.rpc("get_newcomer_gaps", { p_party_member_id: id });
          if (error) throw error;
          return [id, (data ?? []) as NewcomerGap[]] as const;
        }),
      );
      return new Map(entries.filter(([, gaps]) => gaps.length > 0));
    },
    enabled: computed(() => auth.isDM && !!campaign.activeCampaignId && memberIds.value.length > 0),
  });
}

/** Makes the given rows the party's, so the character sees them (and so does anyone who joins later). */
export function useShareWithNewcomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { partyMemberId: string; items: readonly { kind: string; id: string }[] }) => {
      const { data, error } = await supabase.rpc("share_with_newcomer", {
        p_party_member_id: input.partyMemberId,
        p_items: input.items.map(({ kind, id }) => ({ kind, id })),
      });
      if (error) throw error;
      return (data ?? 0) as number;
    },
    // The rings refresh this too (every tab hears its own); invalidating here only makes the notice close at once.
    onSettled: () => queryClient.invalidateQueries({ queryKey: [NEWCOMER_GAPS_KEY] }),
  });
}
