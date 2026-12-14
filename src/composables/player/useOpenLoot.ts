import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { OPEN_LOOT_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import type { CampaignMessage, MessageMetadata, MessageType } from "@/types/chat.types";

const LOOT_TYPES = ["item_drop", "currency_drop", "loot_chest", "player_offer", "vendor_offer"] as const;
const OPEN_LOOT_LIMIT = 50;

/**
 * The loot-shaped messages of the running session, for the Hearth's "Waiting for you" and its tab badge (#1437 t7).
 *
 * One narrow read of `campaign_messages`: only the five loot types, only since the session began, newest 50, and
 * only the columns a card needs. It never loads the chat history, which the app defers until the chat opens (#999).
 * Claim state lives in `metadata` (no table of its own); `openTableItems` decides which of these are still open
 * for this character. Fresh through the campaign doorbell: a chat message rings `OPEN_LOOT_KEY` (registry.ts).
 * `message` and `server_rolled` are not selected, so they hold placeholders here and a card must not read them.
 *
 * `sinceIso` is the running session's start (null between sessions: nothing is read, loot is not counted then).
 */
export function useOpenLoot(sinceIso: () => string | null) {
  const campaign = useCampaignStore();
  const { memberId } = useSeatMember();
  const enabled = computed(() => !!campaign.activeCampaignId && !!memberId.value && !!sinceIso());

  const query = useQuery({
    queryKey: computed(() => [OPEN_LOOT_KEY, campaign.activeCampaignId, sinceIso()]),
    queryFn: async (): Promise<CampaignMessage[]> => {
      const campaignId = campaign.activeCampaignId;
      const since = sinceIso();
      if (!campaignId || !since) throw new Error("useOpenLoot fetched without a campaign and a session");
      const { data, error } = await supabase
        .from("campaign_messages")
        .select("id,campaign_id,user_id,recipient_user_id,sender_name,type,created_at,metadata")
        .eq("campaign_id", campaignId)
        .in("type", [...LOOT_TYPES])
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(OPEN_LOOT_LIMIT);
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        campaign_id: row.campaign_id,
        user_id: row.user_id,
        recipient_user_id: row.recipient_user_id,
        sender_name: row.sender_name,
        type: row.type as MessageType,
        created_at: row.created_at as string, // gte(since) already excludes a null
        metadata: row.metadata as MessageMetadata | null,
        message: "",
        server_rolled: false,
      }));
    },
    enabled,
  });

  /** Empty while loading, between sessions and with no seated character. */
  const messages = computed<CampaignMessage[]>(() => (enabled.value ? (query.data.value ?? []) : []));
  return { messages };
}
