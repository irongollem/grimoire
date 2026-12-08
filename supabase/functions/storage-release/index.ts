// Releases stored files once no database row uses them (#1422).
//
// Two callers. The nightly pg_cron job (via pg_net, no user JWT) authenticates with a shared bearer token and drains
// the queue the release trigger fills. A signed-in user (the art picker's delete, an upload whose save failed, the
// Illuminator's sweep) names up to IN_USE_CHUNK files of one bucket in its own folder; any a row still uses is kept and
// named back in `in_use`. The deciding logic is in `_shared/storage-release.ts`; this file wires the real
// R2, Storage and database calls and tells the two callers apart.

import { serve } from "std/http/server.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { withCors } from "../_shared/cors.ts";
import { json, jsonError, readJsonBody } from "../_shared/pipeline/respond.ts";
import { reportEdgeError } from "../_shared/observability/report.ts";
import { r2ConfigFrom, r2ObjectKey, isR2Bucket, type R2Config } from "../_shared/r2/config.ts";
import { deleteObjects, listObjects } from "../_shared/r2/client.ts";
import { authorizeDeletes } from "../_shared/r2/api.ts";
import { releaseStoredObjects } from "../_shared/storage-accounting.ts";
import { imageProvenanceStem } from "../_shared/provenance/key.ts";
import { drain, releaseNow, IN_USE_CHUNK, type ReleaseDeps, type DueRelease } from "../_shared/storage-release.ts";

const GRACE_TEXT = "24 hours";
const GRACE_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 200;
// The edge runtime allows a few minutes; stopping early leaves the rest queued for tomorrow.
const DEADLINE_MS = 100_000;

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function depsFor(admin: SupabaseClient, r2: R2Config): ReleaseDeps {
  const prefixLength = (bucket: string) => r2ObjectKey(bucket, "").length;
  return {
    async dueReleases(graceText, limit) {
      const { data, error } = await admin.rpc("due_storage_releases", { p_grace: graceText, p_limit: limit });
      if (error) throw new Error(`due_storage_releases: ${error.message}`);
      return (data ?? []) as DueRelease[];
    },
    async stemsInUse(stems) {
      const { data, error } = await admin.rpc("storage_stems_in_use", { p_stems: stems });
      if (error) throw new Error(`storage_stems_in_use: ${error.message}`);
      return (data ?? []) as string[];
    },
    async settle(bucket, stems, before) {
      const { error } = await admin.rpc("settle_storage_releases", { p_bucket: bucket, p_stems: stems, p_before: before });
      if (error) throw new Error(`settle_storage_releases: ${error.message}`);
    },
    async queue(bucket, stems) {
      const { error } = await admin.rpc("queue_storage_releases", { p_bucket: bucket, p_stems: stems });
      if (error) throw new Error(`queue_storage_releases: ${error.message}`);
    },
    async signedSince(bucket, stems, since) {
      const { data, error } = await admin.rpc("storage_stems_signed_since", { p_bucket: bucket, p_stems: stems, p_since: since });
      if (error) throw new Error(`storage_stems_signed_since: ${error.message}`);
      return (data ?? []) as string[];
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
      return (data ?? []).map((entry) => (folder ? `${folder}/${entry.name}` : entry.name));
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

serve(withCors(async (req: Request) => {
  if (req.method !== "POST") return jsonError(405, "method_not_allowed");
  const report = (err: unknown) => void reportEdgeError(err, req);

  const r2 = r2ConfigFrom((key) => Deno.env.get(key));
  if (!r2) return jsonError(503, "r2_not_configured", "R2 is not configured.");

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const expected = Deno.env.get("STORAGE_RELEASE_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    // The drain: the bearer is the shared token. A user's JWT can never equal it, so the mode is told by the match.
    if (expected && token && timingSafeEqual(token, expected)) {
      const result = await drain(depsFor(admin, r2), {
        graceText: GRACE_TEXT,
        batchSize: BATCH_SIZE,
        deadlineMs: DEADLINE_MS,
        now: () => Date.now(),
      });
      // Counts only: a path names an account. The failed stems stay queued and are retried tomorrow.
      if (result.failed > 0) report(new Error(`storage-release: ${result.failed} file(s) could not be deleted; queued again`));
      return json(result);
    }

    if (!authHeader) {
      // No credentials at all: say whether the drain could ever work, so a missing secret is not a mystery 401.
      return expected ? jsonError(401, "unauthorized", "Unauthorized.") : jsonError(503, "release_not_configured", "The release job is not configured.");
    }

    const caller = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user) return jsonError(401, "unauthorized", "Unauthorized.");

    const body = await readJsonBody(req);
    if (!body) return jsonError(400, "invalid_body", "Invalid JSON body.");
    const { bucket, paths } = body;
    if (typeof bucket !== "string" || !bucket) return jsonError(400, "invalid_body", "bucket is required.");
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > IN_USE_CHUNK) {
      return jsonError(400, "invalid_body", `paths must hold 1 to ${IN_USE_CHUNK} files.`);
    }
    if (!paths.every((p): p is string => typeof p === "string" && p.length > 0)) {
      return jsonError(400, "invalid_body", "paths must be non-empty strings.");
    }
    if (!isR2Bucket(bucket)) return jsonError(403, "forbidden", `unknown bucket "${bucket}"`);

    const authorized = authorizeDeletes({ bucket, paths }, {
      userId: user.id,
      isAdmin: user.app_metadata?.role === "admin",
    });
    if (!authorized.allowed) return jsonError(403, "forbidden", authorized.reason);

    const graceSince = new Date(Date.now() - GRACE_MS).toISOString();
    const { deleted, inUse } = await releaseNow(depsFor(admin, r2), bucket, paths.map(imageProvenanceStem), graceSince);
    const kept = new Set(inUse);
    // A queued file counts as released: the drain deletes it once its grace period passes with no row naming it.
    return json({ deleted, in_use: paths.filter((path) => kept.has(imageProvenanceStem(path))) });
  } catch (err) {
    report(err);
    return jsonError(500, "release_failed", "Releasing stored files failed.");
  }
}));
