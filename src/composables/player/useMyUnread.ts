import { computed } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import { REVEALS_KEY } from "@/lib/campaignLiveSync/registry";
import { usePreviewMemberId } from "@/composables/kinship/usePlayerKin";
import { useCampaignStore } from "@/stores/campaign";

/** Every cached unread set, whoever's it is: marking a thing read edits these in place. The `reveals` root rings (SIGNAL_KEYS), so a reveal or an unshare refreshes it without a poll. */
export const MY_UNREAD_KEY = [REVEALS_KEY, "unread"] as const;

/** Every kind `get_my_unread` returns: the one list the type, the read marker's invalidation and the switches derive from. */
export const UNREAD_KINDS = ["npc", "location", "handout", "note", "puzzle", "quest", "notice_board", "discovery", "canon_told", "canon_lore", "canon_backstory"] as const;
export type UnreadKind = (typeof UNREAD_KINDS)[number];

export interface UnreadRow {
  kind: UnreadKind;
  entity_id: string;
  /** When it was revealed to this character. */
  revealed_at: string;
  /** When they last read it, before that reveal; null when never. */
  read_at: string | null;
  /** The thing's title (a handout, note, puzzle, quest, board, truth, secret or lore entry); null for people, places and a backstory, whose names are not read on every page. */
  title: string | null;
}

/**
 * The people, places, handouts, notes, puzzles, quests and notice boards revealed to the caller's character that they have not read since
 * (`get_my_unread`). One request; the server judges it (reveal against the caller's own read marker, still shared,
 * not inherited), so the nav dots, the cards and the Hearth all read the same set. Empty for a DM, who plays a
 * member by passing its id.
 */
export function useMyUnread() {
  const campaign = useCampaignStore();
  const previewMemberId = usePreviewMemberId();
  return useQuery({
    queryKey: computed(() => [...MY_UNREAD_KEY, campaign.activeCampaignId, previewMemberId.value] as const),
    queryFn: async ({ queryKey: [, , cid, previewId] }) => {
      if (!cid) throw new Error("useMyUnread fetched without a campaign — enabled guarantees it's set");
      const { data, error } = await supabase.rpc("get_my_unread", { p_campaign_id: cid, p_play_as_member_id: previewId ?? undefined });
      if (error) throw error;
      return (data ?? []) as UnreadRow[];
    },
    enabled: () => !!campaign.activeCampaignId,
  });
}

/** The ids of one kind in the set, for a card to ask "is this one new". */
export function unreadIdsOf(rows: readonly UnreadRow[] | undefined, kind: UnreadKind): Set<string> {
  return new Set((rows ?? []).filter((r) => r.kind === kind).map((r) => r.entity_id));
}

/** "Is this one new for me", for a card's dot: membership in the same unread set the nav reads, so the two cannot disagree. */
export function useIsUnread(kind: UnreadKind): (id: string) => boolean {
  const { data } = useMyUnread();
  const ids = computed(() => unreadIdsOf(data.value, kind));
  return (id: string) => ids.value.has(id);
}
