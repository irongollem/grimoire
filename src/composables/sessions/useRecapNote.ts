import { useQueryClient } from "@tanstack/vue-query";
import { useCreateNote, useDeleteNote, useUpdateNote } from "@/composables/notes/useNotes";
import { CAMPAIGN_SESSIONS_KEY } from "@/composables/sessions/useCampaignSessions";
import { claimRecapNote, fetchRecapNote } from "@/lib/sessions/recapNote";
import { appendDocument, newSessionNote } from "@/lib/sessions/sessionNoteDraft";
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
