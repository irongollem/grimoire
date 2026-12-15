import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { OPEN_LOOT_KEY } from "@/lib/campaignLiveSync/registry";
import { useCampaignStore } from "@/stores/campaign";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import type { CampaignMessage, MessageMetadata, MessageType } from "@/types/chat.types";

/**
 * The loot rows something can still be done with, per type: a PostgREST mirror of what `openTableItems` accepts,
 * looser where the metadata cannot be asked this way (a chest run empty, a split already acknowledged).
 */
const STILL_OPEN = [
  "and(type.eq.item_drop,metadata->>claimed_by_user_id.is.null,or(metadata->>quantity_remaining.is.null,metadata->>quantity_remaining.neq.0))",
  "and(type.eq.currency_drop,or(metadata->split.not.is.null,metadata->>claimed_by_user_id.is.null))",
  "type.eq.loot_chest",
  "and(type.eq.player_offer,metadata->>sold_to_user_id.is.null)",
  "and(type.eq.vendor_offer,metadata->>paid_by_user_id.is.null)",
].join(",");
const OPEN_LOOT_LIMIT = 50;

/**
 * The loot-shaped messages of the running session, for the Hearth's "Waiting for you" and its tab badge (#1437 t7).
 *
 * One narrow read of `campaign_messages`: only the five loot types, only what is still open, only since the session
 * began, newest 50, and only the columns a card needs. Open is asked in the query, so that claimed drops cannot push
 * an older open one past the limit. It never loads the chat history, which the app defers until the chat opens (#999).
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
        .or(STILL_OPEN)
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
  /** A failed read is not an empty table: the card list says so. */
  const failed = computed(() => enabled.value && query.isError.value);
  return { messages, failed, retry: () => void query.refetch() };
}
