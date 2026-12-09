import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import type { PlayerHandout, ScriptoriumDocument } from "@/scriptorium/public/types";
import { parsePlacedArt } from "@/scriptorium/public/lib/placedArtInFlow";
import { PLAYER_HANDOUTS_KEY } from "@/lib/campaignLiveSync/registry";

/**
 * Query-key root for every player-side handout read (#970). The campaign
 * channel's doorbell rings `scriptorium_documents` only when a SHARED document
 * changes (20261004105821), and useCampaignLiveSync maps that ring to this root
 * alone. Never to the DM's own `scriptorium` root: that would refetch the
 * document a DM is typing into.
 */

// ── Reads ──────────────────────────────────────────────────────────────────────
// A player reads nothing of the documents table itself (20261111070730): a
// placed picture's untreated original sits on the row, and row security cannot
// hide a column. The list comes from get_player_handouts, which returns the list
// columns of this campaign's handouts shared with the reader: the caller's own seat, or the character a DM plays
// at the table, which is the only character a call may name (anyone else naming one is refused); one
// handout comes from get_player_handout, which strips what players may not see.

export type PlayerHandoutSummary = Pick<
  ScriptoriumDocument,
  "id" | "title" | "doc_type" | "campaign_id" | "kind" | "theme" | "updated_at" | "created_at"
>;

/** `playAsMemberId` is the character a DM plays at the table; a player names none and reads as their seat. */
export async function fetchHandouts(campaignId: string, playAsMemberId: string | null = null): Promise<PlayerHandoutSummary[]> {
  const { data, error } = await supabase.rpc("get_player_handouts", {
    p_campaign_id: campaignId,
    p_play_as_member_id: playAsMemberId ?? undefined,
  });
  if (error) throw error;
  return data as PlayerHandoutSummary[];
}

/** Not authorized: Postgres insufficient_privilege, which `get_player_handout` raises for a non-holder. */
const NOT_AUTHORIZED = "42501";

/**
 * One handout and one of its chapters, read through `get_player_handout`: the
 * server strips DM-only blocks and Deep halves, so the body never reaches a
 * player's browser (chapters cannot be selected by players at all). Null when
 * the handout is withdrawn or was never theirs, as before.
 */
export async function fetchHandout(
  id: string,
  chapterId: string | null,
  playAsMemberId: string | null = null,
): Promise<PlayerHandout | null> {
  const { data, error } = await supabase.rpc("get_player_handout", {
    p_document_id: id,
    ...(chapterId ? { p_chapter_id: chapterId } : {}),
    p_play_as_member_id: playAsMemberId ?? undefined,
  });
  if (error) {
    if (error.code === NOT_AUTHORIZED) return null;
    throw error;
  }
  const handout = data as unknown as PlayerHandout;
  // `art` crosses the wire as untrusted JSON: keep only entries a reader can draw.
  if (handout.chapter) handout.chapter.art = parsePlacedArt((handout.chapter as { art?: unknown }).art);
  return handout;
}

/** The handouts shared with the signed-in player in the active campaign. */
export function usePlayerHandouts() {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const tableUi = useTableUiStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  const partyMemberId = computed(() => auth.linkedPartyMemberId);
  const playAsMemberId = computed(() => tableUi.playingAsMemberId);

  return useQuery({
    queryKey: computed(() => [PLAYER_HANDOUTS_KEY, "list", campaignId.value, partyMemberId.value, playAsMemberId.value] as const),
    queryFn: ({ queryKey: [, , cid, pid, playAs] }) => {
      if (!cid || !(playAs ?? pid)) throw new Error("usePlayerHandouts fetched without a campaign and a reader; enabled guarantees both");
      return fetchHandouts(cid, playAs);
    },
    enabled: () => !!campaignId.value && !!(playAsMemberId.value ?? partyMemberId.value),
  });
}

/** One handout with one chapter (the first when `chapterId` is empty), or null when withdrawn. */
export function usePlayerHandout(
  id: MaybeRefOrGetter<string>,
  chapterId: MaybeRefOrGetter<string | null | undefined> = null,
) {
  const campaign = useCampaignStore();
  const auth = useAuthStore();
  const tableUi = useTableUiStore();

  return useQuery({
    queryKey: () => [PLAYER_HANDOUTS_KEY, "one", toValue(id), toValue(chapterId) ?? "first", tableUi.playingAsMemberId] as const,
    queryFn: () => fetchHandout(toValue(id), toValue(chapterId) ?? null, tableUi.playingAsMemberId),
    enabled: () => !!toValue(id) && !!campaign.activeCampaignId && !!(tableUi.playingAsMemberId ?? auth.linkedPartyMemberId),
  });
}
