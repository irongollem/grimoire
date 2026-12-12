/*
 * One deferred release of the files the Illuminator made (bakes, painted masks, textures, AI results) that no saved
 * row ever held: intermediate bakes, and furniture made in a book's draft and never saved.
 *
 * A save, a layer move, a cut and paste or an undo can each stop one place from using a file while another still does.
 * So nothing is released at the moment of the edit: a path only marks a file as a candidate, and the sweep runs when
 * the editor closes (or a book is deleted). The server then decides (`releaseStoredUrls`, #1422): it keeps a file any
 * row still names, queues one uploaded in the last 24 hours for the nightly drain, and deletes the rest. A file a chapter held and dropped is not this module's business: the chapter's
 * release trigger queues it.
 */
import { releaseStoredUrls } from "@/lib/storage";
import { reportHandledError } from "@/lib/observability/sentry";
import { getCurrentUser } from "@/lib/supabase";
import { isAuthorsSheet, isMadeByIlluminator } from "@/scriptorium/illuminator/lib/ownedPictures";

const pending = new Set<string>();

/** Candidates for removal. Only the author's own Illuminator files are kept; an original is never a candidate. */
export function markForSweep(...urls: (string | null | undefined)[]): void {
  const userId = getCurrentUser()?.id;
  for (const url of urls) if (isMadeByIlluminator(url, userId)) pending.add(url);
}

/**
 * The author's own blank-sheet file, offered once nothing on this picture holds it (Flatten replaced it as the
 * original). Anything that is not `{user}/sheet-...` is ignored, so an original is never marked by this. The sweep
 * still asks the server whether any chapter or page refers to it before deleting.
 */
export function markSheetForSweep(url: string | null | undefined): void {
  if (isAuthorsSheet(url, getCurrentUser()?.id)) pending.add(url);
}

/** Offer every marked file to the server. Throws when a release fails; the files stay marked for the next sweep. */
export async function sweepIlluminatorFiles(): Promise<void> {
  if (pending.size === 0) return;
  const snapshot = [...pending];
  // One request per bucket, however many chunks a painting has: each request is one scan of the database. A file the
  // server keeps because a row names it is an answer, not a failure, so it is not marked again.
  await releaseStoredUrls(snapshot);
  for (const url of snapshot) pending.delete(url);
}

/** The sweep for callers that cannot wait on it: a failure is reported, and the files not yet released stay marked. */
export function sweepInBackground(): void {
  sweepIlluminatorFiles().catch((error: unknown) => reportHandledError(error, "scriptorium:sweep"));
}

/** Test seam: forget what is marked. */
export function clearSweepMarks(): void {
  pending.clear();
}
