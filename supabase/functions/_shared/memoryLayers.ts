// What a character carries into its call, and when its older memories are folded into a summary (#1021; maintainer,
// 3 Dec 2026: "key-stone memories and memory summaries"). Pure, and shared by the table, the Voice Coach and the
// browser, like `npcMemories.ts`.
//
// Three layers, measured on 3 Dec 2026 (2 characters x 6 old-memory questions x 3 runs on gpt-6-luna: the 12 newest
// answered 11 of 36, keystones and the 12 newest 22, keystones, a summary and the newest 36, every memory 34):
// - the summary: the character's own account of what has been folded in, written by `memoryFold.ts`;
// - every keystone (a memory that never ages out: written by hand, a promise, a believed lie, or one the DM pinned);
// - every other memory newer than the summary.
// A summary written to keep "a later kindness does not erase an old wrong" is also what carries a lasting feeling: an
// old wrong among eleven kindnesses was outvoted even when every memory was sent.

/** The kind of the one summary row in a character's ledger. Never a kind a character or the DM writes. */
export const SUMMARY_KIND = "summary";

/** Memories newer than the summary are folded once there are more than this many; the call carries all of them until then. */
export const FOLD_AT = 24;
/** How many of the oldest unfolded memories one fold takes (a group written at the same moment is never split). */
export const FOLD_BATCH = 12;
/** Keystones sent, the newest; past it the oldest go unsent (and are logged) until the DM unpins some. */
export const KEYSTONE_MAX = 30;
/** Memories newer than the summary sent when a fold is overdue (it failed): the newest. */
export const RECENT_MAX = FOLD_AT + FOLD_BATCH;

/** The columns of a memory row these rules read; the ledger's own row type adds the rest. */
export interface LedgerRow {
  kind: string;
  body: string;
  created_at: string;
  keystone: boolean;
  covers_until: string | null;
}

export interface Layers<R extends LedgerRow> {
  summary: R | null;
  /** Oldest first. */
  keystones: R[];
  /** Not keystones and newer than the summary; oldest first. */
  recent: R[];
  /** Keystones left out by `KEYSTONE_MAX`. */
  keystonesUnsent: number;
}

const at = (iso: string): number => Date.parse(iso);
const oldestFirst = <R extends LedgerRow>(rows: R[]): R[] => [...rows].sort((a, b) => at(a.created_at) - at(b.created_at));

/** The memories that are folded into nothing yet and are not keystones, oldest first. */
function unfolded<R extends LedgerRow>(rows: readonly R[], summary: R | null): R[] {
  const since = summary?.covers_until ?? null;
  return oldestFirst(rows.filter((r) => r.kind !== SUMMARY_KIND && !r.keystone && (since === null || at(r.created_at) > at(since))));
}

/** A character's ledger (any order) as the three layers its call carries. */
export function memoryLayers<R extends LedgerRow>(rows: readonly R[]): Layers<R> {
  const summary = rows.find((r) => r.kind === SUMMARY_KIND) ?? null;
  const allKeystones = oldestFirst(rows.filter((r) => r.kind !== SUMMARY_KIND && r.keystone));
  const keystones = allKeystones.slice(-KEYSTONE_MAX);
  return { summary, keystones, recent: unfolded(rows, summary).slice(-RECENT_MAX), keystonesUnsent: allKeystones.length - keystones.length };
}

/** The keystones and the recent memories as one list, oldest first: how the call reads them. */
export function ledgerLines<R extends LedgerRow>(layers: Layers<R>): R[] {
  return oldestFirst([...layers.keystones, ...layers.recent]);
}

/**
 * The memories the next fold takes, or null when none is due: once more than `FOLD_AT` memories are newer than the
 * summary, its oldest `FOLD_BATCH`, and every other memory written at the same moment as the last of them (one turn
 * writes its memories together), since the summary's mark is a moment and would otherwise pass over the rest.
 */
export function foldPlan<R extends LedgerRow>(rows: readonly R[]): { fold: R[]; coversUntil: string; summary: R | null } | null {
  const summary = rows.find((r) => r.kind === SUMMARY_KIND) ?? null;
  const open = unfolded(rows, summary);
  if (open.length <= FOLD_AT) return null;
  const last = at(open[FOLD_BATCH - 1].created_at);
  const fold = open.filter((r) => at(r.created_at) <= last);
  return { fold, coversUntil: fold[fold.length - 1].created_at, summary };
}

/** How the summary opens in a character's call. */
export const SUMMARY_HEADER = "What you remember of the story so far, in your own words (older than the memories below):";

/** The summary as its block in the call, or "" without one. */
export function summaryBlock(summary: { body: string } | null): string {
  const body = summary?.body.trim() ?? "";
  return body === "" ? "" : `${SUMMARY_HEADER}\n${body}`;
}
