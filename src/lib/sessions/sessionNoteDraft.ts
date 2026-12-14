import { nobodyAudience } from "@/lib/reveal";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import { appendParagraph } from "@/lib/sessions/sessionLog";
import type { NoteInsert } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";

/**
 * The row a session's note starts as, for every surface that creates one during
 * play (the dashboard's quick line, the live session sheet).
 */
export function newSessionNote(session: CampaignSession, content: string): Omit<NoteInsert, "campaign_id"> {
  return {
    title: sessionLabel(session),
    content,
    tags: [],
    session_id: session.id,
    is_pinned: false,
    ...nobodyAudience(),
    session_start_year: null,
    session_start_month: null,
    session_start_day: null,
    session_end_year: null,
    session_end_month: null,
    session_end_day: null,
    session_real_date: session.played_on,
    linked_calendar_event_id: null,
  };
}

/** False for a note that is not an editor document (legacy HTML): writing into it would destroy it. */
export function isEditorDocument(content: string | null): boolean {
  return appendParagraph(content, "x") !== null;
}

/** `extra`'s blocks after `base`'s. Null when either is not an editor document. */
export function appendDocument(base: string | null, extra: string): string | null {
  if (!isEditorDocument(base) || !isEditorDocument(extra)) return null;
  if (!base) return extra;
  const doc = JSON.parse(base) as { content?: unknown[] };
  const added = (JSON.parse(extra) as { content?: unknown[] }).content ?? [];
  return JSON.stringify({ ...doc, content: [...(doc.content ?? []), ...added] });
}
