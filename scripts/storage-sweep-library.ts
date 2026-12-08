/**
 * Deletes shared library art under `srd/` (including `srd/staging/`) that nothing uses (#1422).
 *
 * Library art that was regenerated or edited while the old file was kept, and a leftover staging folder, sit in R2
 * with no row naming them. A file is unused when the database says so (`storage_stems_in_use`, a scan of every text
 * and JSON column) AND no tracked source file under src/, supabase/functions/, scripts/ or public/ mentions its file
 * name AND nothing under it was written in the last 24 hours. Only `srd/` is ever swept: a user folder is never swept
 * by script, and `library/` and `bases/` are named from code constants, not rows.
 *
 * Deleting goes through the server's own `deleteStem` (R2 objects, Storage copies, `stored_objects`, provenance), so
 * the script and the nightly release job cannot disagree about what "delete a file" means.
 *
 * Dry run by default; it prints counts and byte totals only, never a path.
 *
 * Usage:
 *   npm run storage:sweep-library                      (dry run)
 *   npm run storage:sweep-library -- --write --yes-production
 *   flags: --bucket <id>, --grace-hours <n> (default 24)
 *
 * R2 is never local, so --write always needs --yes-production: a loopback database would answer "nothing is in use"
 * about files in the real bucket.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteObjects, listObjects, listObjectsDetailed } from "../supabase/functions/_shared/r2/client.ts";
import { R2_BUCKET_IDS, r2ConfigFrom, r2ObjectKey, type R2Config } from "../supabase/functions/_shared/r2/config.ts";
import { releaseStoredObjects } from "../supabase/functions/_shared/storage-accounting.ts";
import { IN_USE_CHUNK, deleteStem, type ReleaseDeps } from "../supabase/functions/_shared/storage-release.ts";
import { isCliEntry } from "./lib/cli.ts";
import { isLoopback } from "./lib/dev-stack.ts";
import { DEFAULT_GRACE_HOURS, SWEEP_PREFIX, groupSrdStems, planSweep } from "./lib/librarySweepPlan.ts";
import { createServiceClient, requireEnv } from "./lib/seed-helpers.ts";

const SOURCE_DIRS = ["src", "supabase/functions", "scripts", "public"];
const MAX_SOURCE_BYTES = 2_000_000;

function chunked<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The text of every tracked source file, joined; binaries (a NUL byte) and huge files are skipped. */
function readRepoCorpus(): string {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const listed = execFileSync("git", ["ls-files", "-z", "--", ...SOURCE_DIRS], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const parts: string[] = [];
  for (const file of listed.split("\0")) {
    if (file === "") continue;
    let bytes: Buffer;
    try {
      bytes = readFileSync(`${root}/${file}`);
    } catch {
      continue; // listed but deleted in the working tree
    }
    if (bytes.length > MAX_SOURCE_BYTES || bytes.includes(0)) continue;
    parts.push(bytes.toString("utf8"));
  }
  return parts.join("\n");
}

/** The members `deleteStem` and the in-use check use, mirroring `supabase/functions/storage-release/index.ts`. */
function depsFor(admin: SupabaseClient, r2: R2Config): ReleaseDeps {
  const prefixLength = (bucket: string) => r2ObjectKey(bucket, "").length;
  const unused = (name: string) => () => Promise.reject(new Error(`${name} is not used by the library sweep`));
  return {
    dueReleases: unused("dueReleases"),
    settle: unused("settle"),
    queue: unused("queue"),
    // Fresh files never reach the sweep: it skips anything written inside --grace-hours.
    signedSince: unused("signedSince"),
    async stemsInUse(stems) {
      const { data, error } = await admin.rpc("storage_stems_in_use", { p_stems: stems });
      if (error) throw new Error(`storage_stems_in_use: ${error.message}`);
      if (!Array.isArray(data)) throw new Error("storage_stems_in_use: no list came back");
      return data as string[];
    },
    async listR2Paths(bucket, stem) {
      const keys = await listObjects(r2, r2ObjectKey(bucket, stem));
      return keys.map((key) => key.slice(prefixLength(bucket)));
    },
    async deleteR2Paths(bucket, paths) {
      await deleteObjects(r2, paths.map((path) => r2ObjectKey(bucket, path)));
    },
    async listSupabasePaths(bucket, stem) {
      const cut = stem.lastIndexOf("/");
      const folder = cut === -1 ? "" : stem.slice(0, cut);
      const base = stem.slice(cut + 1);
      const { data, error } = await admin.storage.from(bucket).list(folder, { search: base, limit: 100 });
      if (error) throw new Error(`storage list: ${error.message}`);
      return data.map((entry) => (folder ? `${folder}/${entry.name}` : entry.name));
    },
    async removeSupabasePaths(bucket, paths) {
      const { error } = await admin.storage.from(bucket).remove(paths);
      if (error) throw new Error(`storage remove: ${error.message}`);
    },
    async releaseStored(bucket, paths) {
      await releaseStoredObjects(admin, bucket, paths);
    },
    async clearProvenance(bucket, stems) {
      const { error } = await admin.from("image_provenance").delete().eq("bucket", bucket).in("stem", stems);
      if (error) throw new Error(`image_provenance delete: ${error.message}`);
    },
  };
}

const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      write: { type: "boolean", default: false },
      "yes-production": { type: "boolean", default: false },
      "grace-hours": { type: "string", default: String(DEFAULT_GRACE_HOURS) },
      bucket: { type: "string" },
    },
  });
  const graceHours = Number(values["grace-hours"]);
  if (!Number.isFinite(graceHours) || graceHours < 0) throw new Error("--grace-hours must be a number of hours, 0 or more.");
  const buckets = values.bucket ? [values.bucket] : [...R2_BUCKET_IDS];
  if (values.bucket && !R2_BUCKET_IDS.includes(values.bucket)) {
    throw new Error(`--bucket must be one of: ${R2_BUCKET_IDS.join(", ")}.`);
  }

  const r2 = r2ConfigFrom((key) => process.env[key]);
  if (r2 === null) {
    console.error("R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must all be set.");
    process.exit(1);
  }
  const env = requireEnv();
  const loopback = isLoopback(new URL(env.supabaseUrl).hostname);
  console.log(`Target: ${env.supabaseUrl} (${loopback ? "loopback" : "NOT loopback"}), ${values.write ? "write" : "dry run"}`);
  if (values.write && !values["yes-production"]) {
    throw new Error("Refusing to write without --yes-production: R2 is never local, and the in-use answer must come from the production database.");
  }
  const admin = createServiceClient(env);
  const deps = depsFor(admin, r2);

  const corpus = readRepoCorpus();
  console.log(`Repo text read: ${mb(corpus.length)} MB`);
  const now = new Date();
  let totalUnused = 0;
  let totalBytes = 0;
  let deleted = 0;
  let failed = 0;

  for (const bucket of buckets) {
    const prefix = r2ObjectKey(bucket, SWEEP_PREFIX);
    const listing = (await listObjectsDetailed(r2, prefix)).map((o) => ({
      path: o.key.slice(r2ObjectKey(bucket, "").length),
      size: o.size,
      lastModified: o.lastModified,
    }));
    const candidates = groupSrdStems(listing, now, graceHours);

    const inUse = new Set<string>();
    for (const part of chunked(candidates.groups.map((g) => g.stem), IN_USE_CHUNK)) {
      for (const stem of await deps.stemsInUse(part)) inUse.add(stem);
    }
    const plan = planSweep(candidates.groups, inUse, corpus);
    const found = candidates.groups.length + candidates.recent;
    console.log(
      `${bucket}: ${found} stems found, ${candidates.recent} written within ${graceHours} h, ${plan.inUse} in use, ` +
        `${plan.namedInRepo} named in the repo, ${plan.unused.length} unused (${mb(plan.reclaimableBytes)} MB reclaimable)`,
    );
    totalUnused += plan.unused.length;
    totalBytes += plan.reclaimableBytes;
    if (!values.write) continue;

    let bucketDeleted = 0;
    let bucketFailed = 0;
    for (const group of plan.unused) {
      try {
        await deleteStem(deps, bucket, group.stem);
        bucketDeleted += 1;
      } catch {
        // The message could name a path; count it and let the next run retry.
        bucketFailed += 1;
      }
    }
    deleted += bucketDeleted;
    failed += bucketFailed;
    console.log(`${bucket}: ${bucketDeleted} deleted, ${bucketFailed} failed`);
  }

  console.log(`Total: ${totalUnused} unused stems, ${mb(totalBytes)} MB reclaimable`);
  if (values.write) {
    console.log(`Deleted ${deleted}, failed ${failed}`);
    if (failed > 0) process.exit(1);
  }
}

if (isCliEntry(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
