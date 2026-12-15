import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { useCreateNote, useDeleteNote, useUpdateNote } from "@/composables/notes/useNotes";
import { CAMPAIGN_SESSIONS_KEY } from "@/composables/sessions/useCampaignSessions";
import { PLAYER_RECAP_IDS_KEY } from "@/lib/campaignLiveSync/registry";
import { claimRecapNote, fetchPlayerRecapNoteIds, fetchRecapNote } from "@/lib/sessions/recapNote";
import { appendDocument, newSessionNote } from "@/lib/sessions/sessionNoteDraft";
import { useCampaignStore } from "@/stores/campaign";
import { useTableUiStore } from "@/aiTable/public/table";
import type { Note } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";

/** `claimRecapNote`, then the session log is read again so every surface sees the pointer. */
export function useClaimRecapNote() {
  const queryClient = useQueryClient();
  return async (sessionId: string, noteId: string): Promise<string> => {
    const standing = await claimRecapNote(sessionId, noteId);
    void queryClient.invalidateQueries({ queryKey: [CAMPAIGN_SESSIONS_KEY] });
    return standing;
  };
}

/**
 * Writes the recap of a session that has none (the quick line, the session sheet). When another note was named first,
 * the words go to the end of that one and the note made here is removed. `winner` is that note as it was before the
 * words were added; null when the words stayed in the new note.
 */
export function useStartRecapNote() {
  const create = useCreateNote();
  const update = useUpdateNote();
  const remove = useDeleteNote();
  const claim = useClaimRecapNote();

  return async (session: CampaignSession, words: () => string): Promise<{ id: string; winner: Note | null }> => {
    const mine = await create.mutateAsync(newSessionNote(session, words()));
    let standing: string;
    try {
      standing = await claim(session.id, mine.id);
    } catch (error) {
      // Left in place it would be a stray note, and the retry would write the same words a second time.
      await remove.mutateAsync(mine.id);
      throw error;
    }
    if (standing === mine.id) return { id: mine.id, winner: null };
    const winner = await fetchRecapNote(session.id);
    const merged = winner ? appendDocument(winner.content, words()) : null;
    // A recap in an older format cannot be added to: the words stay in their own note.
    if (!winner || merged === null) return { id: mine.id, winner: null };
    await update.mutateAsync({ id: winner.id, update: { content: merged } });
    await remove.mutateAsync(mine.id);
    return { id: winner.id, winner };
  };
}

/**
 * Which of the player's notes are a session's recap, so their Chronicle. A player cannot read the session log, so the
 * server says (and only of notes they may read). Undefined until it answers: nothing is filed as one or the other
 * before then. `enabled` lets a page that only needs it for unread notes send nothing when there are none.
 */
export function usePlayerRecapNoteIds(enabled: MaybeRefOrGetter<boolean> = true) {
  const campaign = useCampaignStore();
  const tableUi = useTableUiStore();
  const previewMemberId = computed(() => tableUi.playingAsMemberId);
  const query = useQuery({
    queryKey: computed(() => [PLAYER_RECAP_IDS_KEY, campaign.activeCampaignId, previewMemberId.value] as const),
    queryFn: ({ queryKey: [, campaignId, memberId] }) => {
      if (!campaignId) throw new Error("usePlayerRecapNoteIds fetched without a campaign");
      return fetchPlayerRecapNoteIds(campaignId, memberId);
    },
    enabled: () => !!campaign.activeCampaignId && toValue(enabled),
  });
  // The persisted and structurally shared value is the array; the set is what readers ask.
  const recapIds = computed<ReadonlySet<string> | undefined>(() => (query.data.value ? new Set(query.data.value) : undefined));
  return { recapIds, isLoading: query.isLoading, isError: query.isError };
}
