import { computed, isRef, ref } from "vue";
import type { Ref } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { earliestRevealPerNpc } from "@/lib/npcs/peopleLedger";
import { REVEALS_KEY } from "@/lib/campaignLiveSync/registry";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";

/**
 * When each character first met an NPC (the NPC's rows of `reveals`), keyed by
 * party member. The DM may read every row of their campaign. The rows are written
 * by DB triggers alongside `npcs` / `locations` updates, and `reveals` rings the
 * campaign doorbell, which refreshes this root (SIGNAL_KEYS) rather than this
 * query polling.
 */
export function useNpcReveals(npcId: Ref<string> | string) {
  const idRef = isRef(npcId) ? npcId : ref(npcId);
  return useQuery({
    queryKey: computed(() => [REVEALS_KEY, idRef.value] as const),
    queryFn: async ({ queryKey: [, id] }) => {
      const { data, error } = await supabase
        .from("reveals")
        .select("party_member_id,revealed_at")
        .eq("npc_id", id);
      if (error) throw error;
      return new Map(data.map((r) => [r.party_member_id, r.revealed_at] as const));
    },
    enabled: () => !!idRef.value,
  });
}

/**
 * When the viewing character first met each NPC: the previewed member in DM
 * preview, the player's own linked member otherwise. Only the People page reads
 * this, so it is its own query rather than a second request on every
 * `useSharedNpcs` fetch. RLS bounds `reveals` but does not filter it, hence
 * the explicit campaign and member scope, and only the NPC rows are read.
 *
 * The key sits under `REVEALS_KEY`, so the `reveals` doorbell refreshes it: no polling.
 */
export function useMyNpcRevealMoments() {
  const campaign = useCampaignStore();
  const appUi = useAppUiStore();
  const auth = useAuthStore();
  const memberId = computed(() => (appUi.dmPreviewMode ? appUi.dmPreviewPartyMemberId : auth.linkedPartyMemberId));
  return useQuery({
    queryKey: computed(() => [REVEALS_KEY, "mine-npcs", campaign.activeCampaignId, memberId.value] as const),
    queryFn: async ({ queryKey: [, , cid, member] }) => {
      if (!cid || !member) throw new Error("useMyNpcRevealMoments fetched without a campaign and member");
      const { data, error } = await supabase
        .from("reveals")
        .select("npc_id,revealed_at,session_id")
        .not("npc_id", "is", null)
        .eq("campaign_id", cid)
        .eq("party_member_id", member);
      if (error) throw error;
      return earliestRevealPerNpc(data);
    },
    enabled: () => !!campaign.activeCampaignId && !!memberId.value,
  });
}
