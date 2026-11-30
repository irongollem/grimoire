import type { AiProvenance } from "@/ai/provenance";
import type { Audience } from "@/types/audience.types";

export interface Note {
  id: string;
  user_id: string;
  campaign_id: string | null;
  title: string;
  content: string | null; // Tiptap JSON string
  tags: string[];
  /** The session this note records (`campaign_sessions.id`). Null for any other note. */
  session_id: string | null;
  is_pinned: boolean;
  /** Who reads the note: nobody, the party, or the characters in `audience_members` (#1292). */
  audience: Audience;
  /** The named characters, non-empty exactly when `audience` is `members`. A player's read of the row carries none. */
  audience_members: string[];
  // Session date fields — only meaningful when the note is linked to a session
  session_start_year: number | null;
  session_start_month: number | null;
  session_start_day: number | null;
  session_end_year: number | null;
  session_end_month: number | null;
  session_end_day: number | null;
  session_real_date: string | null; // real-world date "YYYY-MM-DD"
  linked_calendar_event_id: string | null;
  sort_order: number | null; // manual drag order; null until the user reorders
  ai_provenance?: AiProvenance | null;
  /**
   * The note read aloud (#1021 row 19): set by the server alone once the Dungeon Master has had it spoken. A hash
   * names which text was spoken; a note changed after `reading_at` has a reading of an earlier version.
   */
  reading_hash?: string | null;
  reading_voice?: "male" | "female" | null;
  reading_chars?: number | null;
  reading_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type NoteInsert = Omit<
  Note,
  "id" | "user_id" | "created_at" | "updated_at" | "sort_order"
>;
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
