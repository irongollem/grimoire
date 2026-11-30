import type { AiProvenance } from "@/ai/provenance";
import type { Tables, TablesInsert } from "./database.generated.ts";

/**
 * A `notes` row. `content` is a Tiptap JSON string; `audience` is who reads the note (#1292), and `audience_members`
 * is non-empty exactly when it is `members` (a player's read of the row carries none). The session date columns are
 * only meaningful when the note is linked to a session (`session_id`); `sort_order` is the manual drag order, null
 * until the user reorders. The `reading_*` columns are the note read aloud (#1021 row 19): set by the server alone
 * once the Dungeon Master has had it spoken, a hash naming which text was spoken, so a note changed after
 * `reading_at` has a reading of an earlier version.
 *
 * What the columns mean beyond their type:
 * - `session_id`: The session this note records (`campaign_sessions.id`). Null for any other note.
 * - `audience`: Who reads the note: nobody, the party, or the characters in `audience_members` (#1292).
 * - `audience_members`: The named characters, non-empty exactly when `audience` is `members`. A player's read of the
 *   row carries none.
 * - `session_real_date`: real-world date "YYYY-MM-DD"
 */
export type Note = Omit<Tables<"notes">, "ai_provenance" | "reading_voice"> & {
  ai_provenance: AiProvenance | null;
  reading_voice: "male" | "female" | null;
};

export type NoteInsert = Omit<
  TablesInsert<"notes">,
  | "id" | "user_id" | "created_at" | "updated_at" | "sort_order" | "demo_source" | "ai_provenance"
  | "reading_hash" | "reading_voice" | "reading_chars" | "reading_at"
> & { ai_provenance?: AiProvenance | null };
export type NoteUpdate = Partial<NoteInsert>;

/** The seven session-date columns of a `Note`, grouped for NoteSessionDatesPanel's v-model. */
export interface NoteSessionDates {
  startYear: number | null;
  startMonth: number | null;
  startDay: number | null;
  endYear: number | null;
  endMonth: number | null;
  endDay: number | null;
  realDate: string | null;
}
