// The server half of "release stored files" (#1422). A trigger queues every file URL a row lets go of; this module
// decides, per queued file, whether anything still names it and deletes the bytes when nothing does. All I/O is
// injected so the decisions are testable without a network. Only counts leave this module: a path carries a user id.

import { imageProvenanceStem } from "./provenance/key.ts";
import { isR2Bucket } from "./r2/config.ts";

export interface DueRelease {
  readonly bucket: string;
  readonly stem: string;
}

export interface ReleaseDeps {
  dueReleases(graceText: string, limit: number): Promise<DueRelease[]>;
  /** The stems any row still names. Slow (a scan of every text column), so callers chunk it. */
  stemsInUse(stems: string[]): Promise<string[]>;
  /** Removes queue entries not released again since `before`. */
  settle(bucket: string, stems: string[], before: string): Promise<void>;
  /** Queues these stems, or puts queued ones back at the end, behind a fresh grace period. */
  queue(bucket: string, stems: string[]): Promise<void>;
  /** The stems signed for upload after `since`: an unsaved form may hold them, so they are not deleted now. */
  signedSince(bucket: string, stems: string[], since: string): Promise<string[]>;
  /** Bucket-relative paths of R2 objects whose key starts with the stem; may over-match. */
  listR2Paths(bucket: string, stem: string): Promise<string[]>;
  deleteR2Paths(bucket: string, paths: string[]): Promise<void>;
  /** Bucket-relative paths of Supabase Storage copies whose name starts with the stem's basename; may over-match. */
  listSupabasePaths(bucket: string, stem: string): Promise<string[]>;
  removeSupabasePaths(bucket: string, paths: string[]): Promise<void>;
  releaseStored(bucket: string, paths: string[]): Promise<void>;
  clearProvenance(bucket: string, stems: string[]): Promise<void>;
}

export interface DrainOptions {
  graceText: string;
  batchSize: number;
  deadlineMs: number;
  now: () => number;
}

export interface DrainResult {
  examined: number;
  deleted: number;
  kept: number;
  files: number;
  /** Stems whose delete threw; they go back to the end of the queue. Counted so a night of failures is not a quiet night. */
  failed: number;
  /** Stems signed for upload while the drain ran; left queued, the next drain decides. */
  deferred: number;
}

/**
 * The stem lookup reads every text column once. Since `20261208233055` it matches paths by equality, so its cost barely
 * depends on how many stems it is asked about (52 took 2.1 s on production, 9 Dec 2026); this cap bounds the request,
 * not the scan. The first version matched a pattern of every stem and timed out past about 50. Reading the tables
 * cold still took 8.4 s, past the 8 s every API call inherits, so the function carries its own 60 s timeout
 * (`20261210064246`).
 */
export const IN_USE_CHUNK = 200;

/** A listing is by prefix, so `u/abc` also lists `u/abcdef.webp`; only the file's own objects count. */
export function filesOfStem(paths: readonly string[], stem: string): string[] {
  return paths.filter((path) => imageProvenanceStem(path) === stem);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Deletes every object of one file and its bookkeeping. Returns how many distinct objects it removed. Exported for
 * `scripts/storage-sweep-library.ts`, which decides "unused" the same way and must delete the same way. */
export async function deleteStem(deps: ReleaseDeps, bucket: string, stem: string): Promise<number> {
  const r2 = filesOfStem(await deps.listR2Paths(bucket, stem), stem);
  const supabase = filesOfStem(await deps.listSupabasePaths(bucket, stem), stem);
  if (r2.length > 0) await deps.deleteR2Paths(bucket, r2);
  if (supabase.length > 0) await deps.removeSupabasePaths(bucket, supabase);
  const all = [...new Set([...r2, ...supabase])];
  await deps.releaseStored(bucket, all);
  await deps.clearProvenance(bucket, [stem]);
  return all.length;
}

export async function drain(deps: ReleaseDeps, opts: DrainOptions): Promise<DrainResult> {
  const result: DrainResult = { examined: 0, deleted: 0, kept: 0, files: 0, failed: 0, deferred: 0 };
  const startedAt = opts.now();

  // Every due entry leaves the due set in its turn: settled (deleted, kept, unknown bucket), put back behind a fresh
  // grace period (a failed delete), or held by an upload signed after its release (which `due_storage_releases` skips).
  // So the read always moves on, and a run of failures at the head of the queue cannot starve the rest.
  while (opts.now() - startedAt < opts.deadlineMs) {
    // Taken before the read: a file released again after this moment keeps its queue entry (settle compares to it).
    const before = new Date(opts.now()).toISOString();
    const due = await deps.dueReleases(opts.graceText, opts.batchSize);
    if (due.length === 0) break;
    result.examined += due.length;

    const byBucket = new Map<string, string[]>();
    for (const { bucket, stem } of due) byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), stem]);

    for (const [bucket, stems] of byBucket) {
      // The trigger parses URLs loosely, so a queued bucket can be anything; only known buckets are ever deleted from.
      if (!isR2Bucket(bucket)) {
        await deps.settle(bucket, stems, before);
        continue;
      }

      const inUse = new Set<string>();
      for (const chunk of chunks(stems, IN_USE_CHUNK)) {
        for (const stem of await deps.stemsInUse(chunk)) inUse.add(stem);
      }

      // An upload signed since this read may be about to be saved into a row the scan could not see yet.
      const free = stems.filter((stem) => !inUse.has(stem));
      const fresh = new Set(free.length > 0 ? await deps.signedSince(bucket, free, before) : []);
      result.deferred += fresh.size;

      const settled: string[] = [];
      const failed: string[] = [];
      for (const stem of stems) {
        if (fresh.has(stem)) continue;
        if (inUse.has(stem)) {
          result.kept += 1;
          settled.push(stem);
          continue;
        }
        try {
          result.files += await deleteStem(deps, bucket, stem);
          result.deleted += 1;
          settled.push(stem);
        } catch {
          // Tried again after another grace period; the error text could name a path, so only the count is reported.
          failed.push(stem);
          result.failed += 1;
        }
      }
      if (settled.length > 0) await deps.settle(bucket, settled, before);
      if (failed.length > 0) await deps.queue(bucket, failed);
    }
  }
  return result;
}

/**
 * A signed-in caller's delete (the art picker, an upload whose save failed, the Illuminator's sweep): one lookup for
 * the whole set. A file a row names is kept. A file signed for upload since `graceSince` is queued instead of deleted:
 * content-addressed names mean an unsaved form in another tab may hold the very same object, and the nightly drain
 * deletes it after the grace period only if nothing has saved it by then. Every other file is removed now.
 */
export async function releaseNow(
  deps: ReleaseDeps,
  bucket: string,
  stems: readonly string[],
  graceSince: string,
): Promise<{ deleted: number; inUse: string[]; queued: string[] }> {
  const unique = [...new Set(stems)];
  if (unique.length > IN_USE_CHUNK) throw new Error(`at most ${IN_USE_CHUNK} files per release`);
  const inUse = new Set(await deps.stemsInUse(unique));
  const free = unique.filter((stem) => !inUse.has(stem));
  const queued = free.length > 0 ? await deps.signedSince(bucket, free, graceSince) : [];
  if (queued.length > 0) await deps.queue(bucket, queued);
  const waiting = new Set(queued);
  let deleted = 0;
  for (const stem of free) if (!waiting.has(stem)) deleted += await deleteStem(deps, bucket, stem);
  return { deleted, inUse: [...inUse], queued };
}
