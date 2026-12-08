/**
 * The one way the browser deletes a stored file (#1422): ask the server, which deletes it only when no row anywhere
 * still names it.
 *
 * Upload names are the hash of their bytes, so two rows can share one object; an unconditional delete from the browser
 * could take a picture out from under another record. Files a row lets go of are released by the server on its own (a
 * trigger queues them, the nightly `storage-release` drain deletes them), so this is only for files no row ever named:
 * the art picker's delete, an upload whose save failed, and the Illuminator's sweep of files it made and dropped.
 */
import { supabase } from "@/lib/supabase";
import { BUCKETS, type BucketKey } from "./buckets";
import { parsePublicUrl } from "./urls";

export type ReleaseOutcome = "deleted" | "in_use";

/** The server checks one set with a single scan of the database; it takes at most this many files (its IN_USE_CHUNK). */
export const RELEASE_BATCH = 200;

/** Delete these files of one bucket and their size variants, except any something still uses. Answers those kept. */
async function releaseStoredFiles(bucket: BucketKey, paths: readonly string[]): Promise<string[]> {
  const kept: string[] = [];
  for (let i = 0; i < paths.length; i += RELEASE_BATCH) {
    const { data, error } = await supabase.functions.invoke<{ deleted: number; in_use: string[] }>("storage-release", {
      body: { bucket: BUCKETS[bucket].id, paths: paths.slice(i, i + RELEASE_BATCH) },
    });
    if (error) throw error;
    if (!data) throw new Error("storage-release answered without a body");
    kept.push(...data.in_use);
  }
  return kept;
}

/** Delete one stored file and its size variants, unless something still uses it. */
export async function releaseStoredFile(bucket: BucketKey, path: string): Promise<ReleaseOutcome> {
  const kept = await releaseStoredFiles(bucket, [path]);
  return kept.includes(path) ? "in_use" : "deleted";
}

/** {@link releaseStoredFiles} by public URL, grouped by bucket. URLs that are not our stored files are left alone. */
export async function releaseStoredUrls(urls: readonly string[]): Promise<void> {
  const byBucket = new Map<BucketKey, string[]>();
  for (const url of urls) {
    const parsed = parsePublicUrl(url);
    if (parsed) byBucket.set(parsed.bucket, [...(byBucket.get(parsed.bucket) ?? []), parsed.path]);
  }
  for (const [bucket, paths] of byBucket) await releaseStoredFiles(bucket, paths);
}

/** {@link releaseStoredFile} by public URL. A URL that is not one of our stored files is left alone. */
export async function releaseStoredUrl(url: string): Promise<ReleaseOutcome | null> {
  const parsed = parsePublicUrl(url);
  if (!parsed) return null;
  return releaseStoredFile(parsed.bucket, parsed.path);
}
