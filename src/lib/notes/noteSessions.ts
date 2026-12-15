import { isPlanned } from "@/lib/sessions/sessionSchedule";
import { sortSessionLog } from "@/lib/sessions/sessionPrefill";
import type { Note } from "@/types/notes.types";
import type { CampaignSession, PlayerSessionLabel } from "@/types/session.types";

/** The session a note points at, looked up in a loaded log; null while it loads or when unlinked. */
export function sessionOf<T extends { id: string }>(
  log: readonly T[] | undefined,
  sessionId: string | null,
): T | null {
  if (sessionId === null || log === undefined) return null;
  return log.find((s) => s.id === sessionId) ?? null;
}

/**
 * The recap of the most recent session that is over and has a dated one: "last
 * time", for a new note's start date to follow. Ordered by when the session sits
 * in the log, never by its number, which is only a label.
 */
export function previousSessionNote(notes: readonly Note[], log: readonly CampaignSession[]): Note | null {
  const byId = new Map(notes.map((n) => [n.id, n]));
  for (const s of sortSessionLog(log)) {
    if (s.started_at && !s.ended_at) continue; // still running
    const note = s.recap_note_id === null ? undefined : byId.get(s.recap_note_id);
    if (note && (note.session_start_year !== null || note.session_end_year !== null)) return note;
  }
  return null;
}

export interface SessionPickerOption {
  id: string;
  /** What the closed field shows: "Session 13 · Bells of Daggerford". */
  name: string;
  /** "Sat 27 Sep", or "" when the log row carries no usable date. */
  day: string;
  running: boolean;
}

/** "Session 13 · Bells of Daggerford" — the picker's own separator, unlike `sessionLabel`'s colon. */
export function pickerName(session: Pick<CampaignSession, "number" | "title">): string {
  const parts = [
    session.number !== null ? `Session ${session.number}` : null,
    session.title?.trim() || null,
  ].filter((p): p is string => p !== null);
  return parts.length ? parts.join(" · ") : "Unnumbered session";
}

/** "Sat 27 Sep", read as a local calendar date for the same reason `formatSessionDay` does. */
export function formatPickerDay(
  row: Pick<CampaignSession, "started_at" | "played_on">,
): string {
  const date = row.started_at
    ? new Date(row.started_at)
    : row.played_on
      ? new Date(`${row.played_on}T12:00:00`)
      : null;
  if (date === null || Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}

/** The picker's list: every session, newest first. */
export function sessionPickerOptions(log: readonly CampaignSession[]): SessionPickerOption[] {
  return sortSessionLog(log).map((s) => ({
    id: s.id,
    name: pickerName(s),
    day: formatPickerDay(s),
    running: !!s.started_at && !s.ended_at,
  }));
}

/**
 * The player's DM Notes: every shared note that is not a session's recap, one written during a session included
 * (it carries its session's tag there). `recapIds` is `get_player_recap_note_ids`.
 */
export function listedNotes<T extends Pick<Note, "id">>(notes: readonly T[], recapIds: ReadonlySet<string>): T[] {
  return notes.filter((n) => !recapIds.has(n.id));
}

/**
 * Where saving or deleting a note lands: a session's recap on that session's page, every other note on the Notes list.
 * `sessionId` is the note's session as it is being saved; moving a recap off its session ends its being the recap.
 */
export function noteHomeRoute(
  noteId: string,
  sessionId: string | null,
  log: readonly Pick<CampaignSession, "id" | "recap_note_id">[] | undefined,
): string {
  const recap = log?.some((s) => s.id === sessionId && s.recap_note_id === noteId) ?? false;
  return recap ? `/sessions/${sessionId}` : "/notes";
}

/**
 * The notes a player's Chronicle lists: the shared session recaps, newest session first (the session's own day, else
 * the note's creation). The rest are the player's DM Notes (`listedNotes`).
 */
export function chronicleNotes<T extends Pick<Note, "id" | "session_id" | "created_at">>(
  notes: readonly T[],
  recapIds: ReadonlySet<string>,
  sessions: readonly Pick<PlayerSessionLabel, "id" | "started_at" | "played_on" | "schedule_status">[] | undefined,
): T[] {
  const when = (n: T): number => {
    const s = sessionOf(sessions, n.session_id);
    const day = s?.started_at ?? (s?.played_on ? `${s.played_on}T12:00:00` : n.created_at);
    return Date.parse(day);
  };
  // The list players read holds planned sessions too (the next one). A plan has no evening to chronicle, so a note
  // pointing at one waits until the session is held.
  const isPlan = (n: T): boolean => {
    const s = sessionOf(sessions, n.session_id);
    return s !== null && isPlanned(s);
  };
  return notes.filter((n) => recapIds.has(n.id) && !isPlan(n)).sort((a, b) => when(b) - when(a));
}
