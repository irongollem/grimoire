import type { RouteLocationRaw } from "vue-router";

/** The note editor, opened to write a session's recap: `?session=<id>&recap=1`, and the first save names the note. */
export function sessionNoteRoute(sessionId: string, options: { chronicler?: boolean } = {}): RouteLocationRaw {
  const query: Record<string, string> = { session: sessionId, recap: "1" };
  if (options.chronicler) query.chronicler = "1";
  return { path: "/notes/new", query };
}

/**
 * Where "End session with recap" lands. A session that already has a recap opens
 * that note: the new-note route would start a second one. `noteId` is undefined
 * when the notes could not be read, so the session's own page is the safe answer.
 */
export function sessionRecapRoute(sessionId: string, noteId: string | null | undefined): RouteLocationRaw {
  if (noteId === undefined) return { path: `/sessions/${sessionId}` };
  if (noteId === null) return sessionNoteRoute(sessionId, { chronicler: true });
  return { path: `/notes/${noteId}`, query: { edit: "true" } };
}
