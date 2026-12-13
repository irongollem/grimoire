import { supabase } from "@/lib/supabase";
import type { Note } from "@/types/notes.types";

/**
 * A session's own note: its recap and chronicle entry, named by `campaign_sessions.recap_note_id` (#1437).
 * `notes.session_id` only says a note was written during a session, and any number may.
 */

/** The id of the session's recap note as the database has it now; null when none is named. */
async function recapNoteId(sessionId: string): Promise<string | null> {
  const { data, error } = await supabase.from("campaign_sessions").select("recap_note_id").eq("id", sessionId).maybeSingle();
  if (error) throw error;
  return (data as { recap_note_id: string | null } | null)?.recap_note_id ?? null;
}

/** The session's recap note read from the database, not a list cache: asked right before writing one. */
export async function fetchRecapNote(sessionId: string): Promise<Note | null> {
  const id = await recapNoteId(sessionId);
  if (id === null) return null;
  const { data, error } = await supabase.from("notes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Note | null;
}

/**
 * Names `noteId` as the session's recap unless it already has one, and returns the id that stands afterwards: the
 * caller's own, or the note that was there first.
 */
export async function claimRecapNote(sessionId: string, noteId: string): Promise<string> {
  const { data, error } = await supabase
    .from("campaign_sessions")
    .update({ recap_note_id: noteId })
    .eq("id", sessionId)
    .is("recap_note_id", null)
    .select("id");
  if (error) throw error;
  if (data.length > 0) return noteId;
  const standing = await recapNoteId(sessionId);
  if (standing === null) throw new Error("The note could not be made this session's recap.");
  return standing;
}

/** The ids of the recap notes a player of this campaign may read (or the character the DM is playing). */
export async function fetchPlayerRecapNoteIds(campaignId: string, playAsMemberId: string | null): Promise<string[]> {
  const { data, error } = await supabase.rpc("get_player_recap_note_ids", {
    p_campaign_id: campaignId,
    p_play_as_member_id: playAsMemberId ?? undefined,
  });
  if (error) throw error;
  return data;
}
