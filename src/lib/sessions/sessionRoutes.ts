import type { RouteLocationRaw } from "vue-router";

/** The note editor, opened to write a session's recap: `?session=<id>&recap=1`, and the first save names the note. */
export function sessionNoteRoute(sessionId: string, options: { chronicler?: boolean } = {}): RouteLocationRaw {
  const query: Record<string, string> = { session: sessionId, recap: "1" };
  if (options.chronicler) query.chronicler = "1";
  return { path: "/notes/new", query };
}

/**
 * "Write the notes" / "Draft with the Chronicler": a session that already has a recap opens that note to type in
 * (the new-note route would start a second one); one without opens the new-note route, whose first save names the
 * note as the recap. Only `chronicler` opens the AI card.
 */
export function sessionWriteRoute(
  sessionId: string,
  recapNoteId: string | null | undefined,
  options: { chronicler?: boolean } = {},
): RouteLocationRaw {
  if (!recapNoteId) return sessionNoteRoute(sessionId, options);
  const query: Record<string, string> = { edit: "true" };
  if (options.chronicler) query.chronicler = "1";
  return { path: `/notes/${recapNoteId}`, query };
}

/**
 * Where "End session with recap" lands, never the AI card: the DM chose to write, and drafting is its own button. A session that already has a recap opens
 * that note: the new-note route would start a second one. `noteId` is undefined
 * when the notes could not be read, so the session's own page is the safe answer.
 */
export function sessionRecapRoute(sessionId: string, noteId: string | null | undefined): RouteLocationRaw {
  if (noteId === undefined) return { path: `/sessions/${sessionId}` };
  if (noteId === null) return sessionNoteRoute(sessionId);
  return { path: `/notes/${noteId}`, query: { edit: "true" } };
}
