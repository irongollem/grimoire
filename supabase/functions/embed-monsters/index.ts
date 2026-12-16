import { serve } from "std/http/server.ts";
import { createClient, type User } from "@supabase/supabase-js";
import { serveUser } from "../_shared/pipeline/serveUser.ts";
import { json, jsonError, rateLimited, readJsonBody } from "../_shared/pipeline/respond.ts";
import { requireAdmin } from "../_shared/requireAdmin.ts";
import { isAccountSuspended, isChildAccount, suspendedResponse } from "../_shared/accountGate.ts";
import { fetchPlatformKeys } from "../_shared/platform-keys.ts";
import { recordFreeGeneration } from "../_shared/credits.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { buildMonsterEmbedText, monsterEmbedHash, type EmbeddableMonster } from "../_shared/monsterEmbedText.ts";
import { upsertEmbeddingsInChunks } from "../_shared/embeddingUpsert.ts";
import { authorizeRows, parseManyIds, type OwnedRow } from "../_shared/embedMany.ts";
import { allowsCall } from "../_shared/aiCalls.ts";
import { embeddable } from "../_shared/embeddingGate.ts";
import { isCampaignDm } from "../_shared/campaignAccess.ts";
import { classifyEmbeddings } from "../_shared/embeddingAudit.ts";
import {
  EmbeddingProviderConfigError,
  isEmbeddingStale,
  resolveEmbeddingProvider,
  toVectorLiteral,
  type EmbeddingProvider,
  type EmbeddingUsage,
} from "../_shared/embeddings.ts";

/**
 * Embedding endpoint for #595 (retrieval-backed monster selection). Two
 * modes sharing one entry point because both ultimately do the same three
 * things — build text, embed it, upsert the vector — against the two
 * monster-embedding side tables (library_monster_embeddings /
 * monster_embeddings; see
 * supabase/migrations/20260803000001_rag_monster_embeddings.sql):
 *
 *   mode: "batch"  — admin-gated backfill/repair, driven by repeated calls
 *                    (see `remaining` in the response).
 *   mode: "single" — embed-on-write for one of the caller's own custom
 *                    monsters, called fire-and-forget after create/save.
 *   mode: "many"   — up to MANY_MAX_IDS of the caller's own custom monsters in
 *                    ONE provider call (#972), for a bulk create or a copy to
 *                    another campaign. Same per-row authorization as "single".
 *   mode: "audit"  — read-only (#848): which of the caller's own custom monsters
 *                    in one campaign have no vector or an out-of-date one.
 *                    Makes no provider call, so it is neither rate-limited nor
 *                    recorded; the client then repairs with "many".
 *
 * NOT CHARGED, BUT RECORDED: embedding is infrastructure that makes the
 * Encounter Suggester's retrieval possible, not a user-facing generation in
 * its own right, so #595 specifies no credit deduction for it — the
 * encounter generation it serves is already charged. But every provider
 * call still goes through `recordFreeGeneration()` with a delta of 0 and the
 * real model/provider/input_tokens, generation type "monster_embedding"
 * (seeded at 0 credits in `ai_generation_credit_costs` by the migration).
 * The platform key paid for this call, so it is written as a free line (delta 0).
 * A call that wrote no ledger row would be invisible spend: the owner prices features from
 * measured provider cost, not usage estimates, and `ai_model_pricing` has
 * rows for the embedding models specifically so this cost is measurable.
 * Batch mode writes ONE row per invocation (summed tokens across the whole
 * batch), not one per monster — ~37 rows for a full 3,639-row backfill, not
 * 3,639. Single mode writes one row per actual embed, and none at all when
 * the unchanged-hash/model short-circuit fires, since no provider call was
 * made and there is nothing to log.
 *
 * NOT the shared `ai_generation` bucket: that one throttles expensive,
 * user-visible generations (see generate-encounter/index.ts), and spending it
 * here would let ordinary monster editing — mode: "single" fires on every
 * save — exhaust a DM's generation budget for something they didn't ask for
 * and never see. This uses its own `entity_embedding` bucket instead, counted
 * past the short-circuit so it measures embeddings bought rather than saves
 * attempted.
 *
 * It previously had no limit at all, justified partly by "the per-entity quota
 * that already caps how many monsters a user can create". That holds on free
 * (3 monsters, 10 NPCs, 10 locations) and not on Pro, whose `quotas` is `{}` —
 * so a Pro account editing in a loop had no ceiling of any kind. The other
 * guards named there do still apply and still carry most of the weight: auth +
 * ownership (mode: "single" verifies monsters.user_id === auth.uid()) and the
 * unchanged-hash/model short-circuit below, which means most saves make no
 * provider call at all.
 */

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ── Batch mode: target table config ──────────────────────────────────────

type BatchTarget = "library" | "custom";

interface TargetConfig {
  mainTable: "library_monsters" | "monsters";
  sideTable: "library_monster_embeddings" | "monster_embeddings";
  /** FK column on the side table pointing back at the main table's id. */
  idColumn: "library_monster_id" | "monster_id";
}

const TARGET_CONFIG: Record<BatchTarget, TargetConfig> = {
  library: { mainTable: "library_monsters", sideTable: "library_monster_embeddings", idColumn: "library_monster_id" },
  custom: { mainTable: "monsters", sideTable: "monster_embeddings", idColumn: "monster_id" },
};

const DEFAULT_BATCH_LIMIT = 100;
const MAX_BATCH_LIMIT = 500;

function clampBatchLimit(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return DEFAULT_BATCH_LIMIT;
  return Math.min(Math.floor(raw), MAX_BATCH_LIMIT);
}

// Both tables carry `description` (library_monsters since 20261004213715), so
// one select serves both and their embed text is built from the same fields.
const SOURCE_SELECT = "id, name, monster_type, size, habitat, tags, description, stat_block";
// A DM's own monsters also carry whose campaign they are, which says whether they may be embedded at all.
const OWN_SELECT = `${SOURCE_SELECT}, campaign_id, user_id`;

interface MonsterSourceRow {
  id: string;
  name: string;
  monster_type: string | null;
  size: string | null;
  habitat: string | null;
  tags: string[] | null;
  description: string | null;
  stat_block: { challenge_rating?: string | null };
  campaign_id?: string | null;
  user_id?: string | null;
}

function toMonsterSourceRow(row: Record<string, unknown>): MonsterSourceRow {
  return {
    id: row.id as string,
    name: row.name as string,
    monster_type: (row.monster_type as string | null) ?? null,
    size: (row.size as string | null) ?? null,
    habitat: (row.habitat as string | null) ?? null,
    tags: (row.tags as string[] | null) ?? null,
    description: (row.description as string | null) ?? null,
    stat_block: row.stat_block as MonsterSourceRow["stat_block"],
    campaign_id: (row.campaign_id as string | null) ?? null,
    user_id: (row.user_id as string | null) ?? null,
  };
}

interface StoredEmbeddingRow {
  source_hash: string;
  embedding_model: string;
}

// A plain .select() can be silently capped by the project's configured
// PostgREST max-rows setting -- for library_monsters (~3,541 rows) that
// would make a "remaining" count that's supposed to cover the whole table
// quietly wrong. Explicit range-paginated reads are the only way to
// guarantee every row is seen regardless of that setting.
const PAGE_SIZE = 1000;

/** All rows of the target's main table, paginated. Custom target excludes
 * Open5e-imported rows: match_custom_monsters already filters
 * coalesce(open5e_import, false) = false at query time, so a legacy
 * imported row's embedding is never read -- embedding it anyway would just
 * spend platform API budget on a vector nothing ever queries. */
async function fetchAllSourceRows(target: BatchTarget): Promise<MonsterSourceRow[]> {
  const config = TARGET_CONFIG[target];
  const rows: MonsterSourceRow[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = target === "library"
      ? await admin.from(config.mainTable).select(SOURCE_SELECT).order("id").range(offset, offset + PAGE_SIZE - 1)
      : await admin.from(config.mainTable).select(OWN_SELECT).eq("open5e_import", false).order("id")
        .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Failed to read ${config.mainTable}: ${error.message}`);
    const page = (data ?? []) as Record<string, unknown>[];
    for (const row of page) rows.push(toMonsterSourceRow(row));
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

/** All stored embedding metadata (hash + model, not the vector itself) for the
 * target's side table, keyed by main-table id. Paginated for the same reason
 * as `fetchAllSourceRows`. */
async function fetchAllStoredMeta(target: BatchTarget): Promise<Map<string, StoredEmbeddingRow>> {
  const config = TARGET_CONFIG[target];
  const map = new Map<string, StoredEmbeddingRow>();
  let offset = 0;
  for (;;) {
    const { data, error } = await admin
      .from(config.sideTable)
      .select(`${config.idColumn}, source_hash, embedding_model`)
      .order(config.idColumn)
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Failed to read ${config.sideTable}: ${error.message}`);
    const page = (data ?? []) as Record<string, unknown>[];
    for (const row of page) {
      map.set(row[config.idColumn] as string, {
        source_hash: row.source_hash as string,
        embedding_model: row.embedding_model as string,
      });
    }
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return map;
}

interface Candidate {
  id: string;
  text: string;
  hash: string;
}

/** Scans the whole target table and returns rows needing a fresh embedding
 * (missing, changed text, or a different embedding_model than `provider`'s —
 * see isEmbeddingStale), alongside the total row count scanned. */
async function findStaleCandidates(
  target: BatchTarget,
  provider: EmbeddingProvider,
): Promise<{ stale: Candidate[]; scanned: number }> {
  const [allRows, storedById] = await Promise.all([fetchAllSourceRows(target), fetchAllStoredMeta(target)]);
  // Rows whose campaign chose No AI are never embedded; library rows have no campaign and pass.
  const may = await embeddable(admin, "embed-monsters", allRows);
  const rows = allRows.filter(may);

  const stale: Candidate[] = [];
  for (const row of rows) {
    const text = buildMonsterEmbedText(toEmbeddable(row));
    const hash = await monsterEmbedHash(text);
    const stored = storedById.get(row.id) ?? null;
    if (isEmbeddingStale(stored, { sourceHash: hash, model: provider.model })) {
      stale.push({ id: row.id, text, hash });
    }
  }
  return { stale, scanned: rows.length };
}

/** Resolves the platform embedding provider, mapping a misconfiguration
 * (no provider enabled, more than one enabled, missing platform key, ...)
 * to a 503 rather than a 500 -- this is an ops/config problem, not a bug. */
async function resolvePlatformProvider(): Promise<EmbeddingProvider | Response> {
  const platformKeys = await fetchPlatformKeys(admin, ["openai", "gemini"]);
  try {
    return await resolveEmbeddingProvider(admin, {
      openai: platformKeys.openai ?? null,
      gemini: platformKeys.gemini ?? null,
    });
  } catch (e) {
    if (e instanceof EmbeddingProviderConfigError) {
      return jsonError(503, "embedding_provider_unavailable", "No embedding provider is available right now.", { detail: e.message });
    }
    throw e;
  }
}

async function handleBatch(body: { target?: unknown; limit?: unknown }, adminUserId: string): Promise<Response> {
  const target = body.target;
  if (target !== "library" && target !== "custom") {
    return jsonError(400, "invalid_target", "Invalid target: must be 'library' or 'custom'.");
  }
  const limit = clampBatchLimit(body.limit);

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  let stale: Candidate[], scanned: number;
  try {
    ({ stale, scanned } = await findStaleCandidates(target, provider));
  } catch (e) {
    console.error("embed-monsters batch scan failed:", e);
    return jsonError(500, "scan_failed", e instanceof Error ? e.message : "Failed to scan for stale embeddings");
  }

  const candidates = stale.slice(0, limit);
  const skipped = scanned - stale.length;
  const remaining = stale.length - candidates.length;

  if (candidates.length === 0) {
    return json({ processed: 0, skipped, remaining });
  }

  let vectors: number[][];
  let usage: EmbeddingUsage;
  try {
    ({ vectors, usage } = await provider.embed(candidates.map((c) => c.text)));
  } catch (e) {
    console.error("embed-monsters batch embed failed:", e);
    return jsonError(502, "embedding_failed", e instanceof Error ? e.message : "Embedding failed");
  }

  // Real provider spend was just incurred, regardless of whether the DB
  // write below succeeds -- record it now. ONE row for the whole batch
  // (summed input tokens), not one per monster -- see the module doc.
  // recordFreeGeneration, NOT recordGeneration: this is spend WE
  // incurred on the platform key, and recordGeneration with no cost writes nothing.
  await recordFreeGeneration(admin, adminUserId, "monster_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

  const config = TARGET_CONFIG[target];
  const upsertRows = candidates.map((c, i) => ({
    [config.idColumn]: c.id,
    embedding: toVectorLiteral(vectors[i]),
    embedding_model: provider.model,
    source_hash: c.hash,
  }));

  // A few rows per statement: see embeddingUpsert.ts for the timeout this avoids.
  const { error: upsertError } = await upsertEmbeddingsInChunks(admin, config.sideTable, upsertRows, config.idColumn);
  if (upsertError) {
    console.error(`embed-monsters batch upsert failed (${config.sideTable}):`, upsertError.message);
    return jsonError(500, "store_failed", "Failed to store embeddings");
  }

  return json({ processed: candidates.length, skipped, remaining });
}

/** Shared front door of the per-user modes: suspended accounts refused, child accounts skipped with a 200 (see
 * below). The bearer token was verified by `serveUser`. */
async function authenticateWriter(user: User): Promise<{ id: string } | Response> {
  if (await isAccountSuspended(admin, user.id)) return suspendedResponse();

  // Single mode runs fire-and-forget after a save, so a child is skipped with
  // a 200 rather than refused: a 403 would surface as nothing the child could
  // act on, and a child never queries retrieval anyway. A failed lookup is
  // refused, though, not waved through: embedding is free, so no credit or Pro
  // check further down would stop a child's text reaching the provider.
  let child = false;
  try {
    child = await isChildAccount(admin, user.id);
  } catch (e) {
    console.error("embed-monsters: child-account check failed:", e);
    return jsonError(503, "account_check_failed", "Your account could not be checked. Please try again.");
  }
  if (child) return json({ skipped: "child_account" }, 200);

  return user;
}

// ── Single mode ───────────────────────────────────────────────────────────

function toEmbeddable(row: MonsterSourceRow): EmbeddableMonster {
  return {
    name: row.name,
    monster_type: row.monster_type,
    size: row.size,
    habitat: row.habitat,
    tags: row.tags,
    description: row.description,
    stat_block: row.stat_block,
  };
}

interface FullMonsterRow extends MonsterSourceRow {
  user_id: string;
}

async function handleSingle(user: User, body: { monster_id?: unknown }): Promise<Response> {
  const monsterId = body.monster_id;
  if (typeof monsterId !== "string" || !monsterId) return jsonError(400, "invalid_body", "Missing monster_id.");

  const gate = await authenticateWriter(user);
  if (gate instanceof Response) return gate;

  const { data: monsterData, error: monsterError } = await admin
    .from("monsters")
    .select("id, user_id, campaign_id, name, monster_type, size, habitat, tags, description, stat_block")
    .eq("id", monsterId)
    .maybeSingle();
  if (monsterError) {
    console.error("embed-monsters single lookup failed:", monsterError.message);
    return jsonError(500, "monster_read_failed", "Failed to load monster.");
  }
  const monster = monsterData as FullMonsterRow | null;
  if (!monster) return jsonError(404, "monster_not_found", "Monster not found.");

  // The whole authorization story for this mode: a DM may only trigger
  // embedding for their own monster, never someone else's, even though the
  // service-role client above bypasses RLS. Never trust a caller-supplied
  // user id -- identity comes only from the verified bearer token.
  if (monster.user_id !== user.id) return jsonError(403, "forbidden", "That monster is not yours.");

  // The campaign chose No AI: nothing of it is sent to a provider.
  if (!(await embeddable(admin, "embed-monsters", [monster]))(monster)) {
    return json({ embedded: false, monster_id: monsterId, reason: "ai_off" });
  }

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  const text = buildMonsterEmbedText(toEmbeddable(monster));
  const hash = await monsterEmbedHash(text);

  const { data: existingData, error: existingError } = await admin
    .from("monster_embeddings")
    .select("source_hash, embedding_model")
    .eq("monster_id", monsterId)
    .maybeSingle();
  if (existingError) {
    console.error("embed-monsters single stored-meta lookup failed:", existingError.message);
    return jsonError(500, "embedding_read_failed", "Failed to load existing embedding.");
  }
  const stored = existingData as StoredEmbeddingRow | null;

  // Short-circuit: no API call, no write, when nothing has actually changed.
  if (!isEmbeddingStale(stored, { sourceHash: hash, model: provider.model })) {
    return json({ embedded: false, monster_id: monsterId, source_hash: hash, reason: "unchanged" });
  }

  // Counted here, past the short-circuit, so the bucket measures embeddings
  // actually bought rather than saves attempted — see the same placement and
  // the same reasoning in embed-content/index.ts. Shares the `entity_embedding`
  // bucket with it deliberately: it is one daily ceiling on what an account can
  // spend of ours, not one per edge function.
  if (!(await checkRateLimit(admin, user.id, "entity_embedding"))) {
    return jsonError(429, "rate_limited", "That is a lot of requests in a short time. Wait a minute and try again.", { monster_id: monsterId });
  }

  let vectors: number[][];
  let usage: EmbeddingUsage;
  try {
    ({ vectors, usage } = await provider.embed([text]));
  } catch (e) {
    console.error("embed-monsters single embed failed:", e);
    return jsonError(502, "embedding_failed", e instanceof Error ? e.message : "Embedding failed");
  }

  // One row per actual embed -- the short-circuit above already returned
  // before this point when there was nothing to log. Platform-paid, charged to
  // nobody -- see recordFreeGeneration's note.
  await recordFreeGeneration(admin, user.id, "monster_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

  const { error: upsertError } = await admin.from("monster_embeddings").upsert({
    monster_id: monsterId,
    embedding: toVectorLiteral(vectors[0]),
    embedding_model: provider.model,
    source_hash: hash,
  }, { onConflict: "monster_id" });
  if (upsertError) {
    console.error("embed-monsters single upsert failed:", upsertError.message);
    return jsonError(500, "store_failed", "Failed to store embedding.");
  }

  return json({ embedded: true, monster_id: monsterId, source_hash: hash });
}

// ── Many mode ─────────────────────────────────────────────────────────────

async function handleMany(user: User, body: { monster_ids?: unknown }): Promise<Response> {
  const parsed = parseManyIds(body.monster_ids);
  if ("error" in parsed) return jsonError(parsed.status, "invalid_body", parsed.error);
  const { ids } = parsed;

  const gate = await authenticateWriter(user);
  if (gate instanceof Response) return gate;

  const { data: rowData, error: rowError } = await admin
    .from("monsters")
    .select("id, user_id, campaign_id, name, monster_type, size, habitat, tags, description, stat_block")
    .in("id", ids);
  if (rowError) {
    console.error("embed-monsters many lookup failed:", rowError.message);
    return jsonError(500, "monster_read_failed", "Failed to load monsters.");
  }
  const rows = ((rowData ?? []) as Record<string, unknown>[]).map((r) => ({
    ...toMonsterSourceRow(r),
    user_id: r.user_id as string,
  }));

  // Per row, as handleSingle does: a DM may only embed their own monsters, and
  // monsters carry no campaign rule (null), so one foreign id is reported in
  // `forbidden` without sinking the rest of a bulk copy's batch.
  const authorised = authorizeRows<MonsterSourceRow & OwnedRow>(ids, rows, user.id, null);
  const { forbidden, notFound } = authorised;
  const may = await embeddable(admin, "embed-monsters", authorised.allowed);
  const allowed = authorised.allowed.filter(may);
  // `off`: rows left alone because their campaign chose No AI. Handled, not failed.
  const off = authorised.allowed.filter((r) => !may(r)).map((r) => r.id);
  const result = { embedded: [] as string[], unchanged: [] as string[], off, forbidden, notFound };
  if (allowed.length === 0) return json(result);

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  const { data: storedData, error: storedError } = await admin
    .from("monster_embeddings")
    .select("monster_id, source_hash, embedding_model")
    .in("monster_id", allowed.map((r) => r.id));
  if (storedError) {
    console.error("embed-monsters many stored-meta lookup failed:", storedError.message);
    return jsonError(500, "embedding_read_failed", "Failed to load existing embeddings.");
  }
  const storedById = new Map<string, StoredEmbeddingRow>();
  for (const s of (storedData ?? []) as Record<string, unknown>[]) {
    storedById.set(s.monster_id as string, {
      source_hash: s.source_hash as string,
      embedding_model: s.embedding_model as string,
    });
  }

  const stale: Candidate[] = [];
  for (const row of allowed) {
    const text = buildMonsterEmbedText(toEmbeddable(row));
    const hash = await monsterEmbedHash(text);
    if (isEmbeddingStale(storedById.get(row.id) ?? null, { sourceHash: hash, model: provider.model })) {
      stale.push({ id: row.id, text, hash });
    } else {
      result.unchanged.push(row.id);
    }
  }
  // Nothing stale: no rate-limit spend, same as single mode's short-circuit.
  if (stale.length === 0) return json(result);

  // One unit per embedding actually bought, charged whole: a batch that does
  // not fit is refused rather than partly done, so the client can stop. Same
  // `entity_embedding` bucket as single mode and embed-content.
  if (!(await checkRateLimit(admin, user.id, "entity_embedding", stale.length))) {
    return rateLimited();
  }

  let vectors: number[][];
  let usage: EmbeddingUsage;
  try {
    ({ vectors, usage } = await provider.embed(stale.map((c) => c.text)));
  } catch (e) {
    console.error("embed-monsters many embed failed:", e);
    return jsonError(502, "embedding_failed", e instanceof Error ? e.message : "Embedding failed");
  }

  // ONE ledger row with the summed tokens, as batch mode records it.
  await recordFreeGeneration(admin, user.id, "monster_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

  const config = TARGET_CONFIG.custom;
  const upsertRows = stale.map((c, i) => ({
    [config.idColumn]: c.id,
    embedding: toVectorLiteral(vectors[i]),
    embedding_model: provider.model,
    source_hash: c.hash,
  }));
  const { stored, error: upsertError } = await upsertEmbeddingsInChunks(admin, config.sideTable, upsertRows, config.idColumn);
  // Whatever was stored before a failure stays stored, and is reported.
  result.embedded = stale.slice(0, stored).map((c) => c.id);
  if (upsertError) {
    console.error("embed-monsters many upsert failed:", upsertError.message);
    return jsonError(500, "store_failed", "Failed to store embeddings.", result);
  }
  return json(result);
}

// ── Audit mode ────────────────────────────────────────────────────────────

/** Ids per `.in()` request: keeps the URL well under the gateway's length cap. */
const AUDIT_ID_CHUNK = 200;

/** Per-campaign "what needs indexing" scan (#848). DM-gated; a missing campaign
 * and a non-DM both answer 403 so existence does not leak. Only the caller's
 * own rows, since "many" (the repair) refuses anyone else's, and never
 * open5e_import rows, which match_custom_monsters does not read. No rate limit
 * and no ledger row: nothing here calls the provider. */
async function handleAudit(user: User, body: { campaign_id?: unknown }): Promise<Response> {
  if (typeof body.campaign_id !== "string" || body.campaign_id.length === 0) {
    return jsonError(400, "invalid_body", "campaign_id is required.");
  }
  const campaignId = body.campaign_id;

  const gate = await authenticateWriter(user);
  if (gate instanceof Response) return gate;

  const { data: campaign, error: campaignError } = await admin
    .from("campaigns")
    .select("id, user_id, ai_level")
    .eq("id", campaignId)
    .maybeSingle();
  if (campaignError) {
    console.error("embed-monsters audit campaign lookup failed:", campaignError.message);
    return jsonError(500, "campaign_read_failed", "Failed to load campaign.");
  }
  if (!campaign || !(await isCampaignDm(admin, campaign, user.id))) {
    return jsonError(403, "forbidden", "Only the campaign's DM can do this.");
  }

  // At No AI nothing is missing from the index, because nothing belongs in it.
  if (!allowsCall(campaign.ai_level, "embed-monsters")) return json({ kinds: [{ kind: "monster", missing: [], outdated: [] }] });

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  try {
    const rows: MonsterSourceRow[] = [];
    let offset = 0;
    for (;;) {
      const { data, error } = await admin
        .from("monsters")
        .select(SOURCE_SELECT)
        .eq("campaign_id", campaignId)
        .eq("user_id", user.id)
        .eq("open5e_import", false)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(`Failed to read monsters: ${error.message}`);
      const page = (data ?? []) as Record<string, unknown>[];
      for (const row of page) rows.push(toMonsterSourceRow(row));
      if (page.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    const stored = new Map<string, StoredEmbeddingRow>();
    for (let i = 0; i < rows.length; i += AUDIT_ID_CHUNK) {
      const { data, error } = await admin
        .from("monster_embeddings")
        .select("monster_id, source_hash, embedding_model")
        .in("monster_id", rows.slice(i, i + AUDIT_ID_CHUNK).map((r) => r.id));
      if (error) throw new Error(`Failed to read monster_embeddings: ${error.message}`);
      for (const s of (data ?? []) as Record<string, unknown>[]) {
        stored.set(s.monster_id as string, {
          source_hash: s.source_hash as string,
          embedding_model: s.embedding_model as string,
        });
      }
    }

    const fresh = await Promise.all(
      rows.map(async (row) => ({ id: row.id, hash: await monsterEmbedHash(buildMonsterEmbedText(toEmbeddable(row))) })),
    );
    return json({ kinds: [{ kind: "monster", ...classifyEmbeddings(fresh, stored, provider.model) }] });
  } catch (e) {
    console.error("embed-monsters audit failed:", e);
    return jsonError(500, "audit_failed", "Failed to audit embeddings.");
  }
}

// ── Handler ───────────────────────────────────────────────────────────────

serve(serveUser(async ({ req, user }) => {
  const body = (await readJsonBody(req)) as
    | { mode?: unknown; target?: unknown; limit?: unknown; monster_id?: unknown; monster_ids?: unknown; campaign_id?: unknown }
    | null;
  if (!body) return jsonError(400, "invalid_body", "The request body must be a JSON object.");

  if (body.mode === "batch") {
    // `requireAdmin` stays the one edge reader of the admin claim.
    const gate = await requireAdmin(req);
    if (gate instanceof Response) return gate;
    if (await isAccountSuspended(admin, gate.id)) return suspendedResponse();
    return handleBatch(body, gate.id);
  }

  if (body.mode === "single") return handleSingle(user, body);
  if (body.mode === "many") return handleMany(user, body);
  if (body.mode === "audit") return handleAudit(user, body);

  return jsonError(400, "invalid_mode", "Invalid mode: must be 'batch', 'single', 'many' or 'audit'.");
}));
