import { serve } from "std/http/server.ts";
import { createClient } from "@supabase/supabase-js";
import { withCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/requireAdmin.ts";
import { isAccountSuspended, isChildAccount, suspendedResponse } from "../_shared/accountGate.ts";
import { fetchPlatformKeys } from "../_shared/platform-keys.ts";
import { recordFreeGeneration } from "../_shared/credits.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { collectMentions, loadMentionNames, type MentionKey, type MentionNameOf } from "../_shared/mentionNames.ts";
import { buildCanonEmbedText, buildFactionEmbedText, buildItemEmbedText, buildLocationEmbedText, buildNoteEmbedText, buildNpcEmbedText, buildQuestEmbedText, entityEmbedHash } from "../_shared/entityEmbedText.ts";
import { loadTieExtras, type TieExtras, type TieSubjectKind } from "../_shared/embedTies.ts";
import { upsertEmbeddingsInChunks } from "../_shared/embeddingUpsert.ts";
import { authorizeRows, campaignIdsToCheck, parseManyIds, type OwnedRow } from "../_shared/embedMany.ts";
import { allowsCall } from "../_shared/aiCalls.ts";
import { embeddable, type GatedRow } from "../_shared/embeddingGate.ts";
import { isCampaignDm } from "../_shared/campaignAccess.ts";
import { classifyEmbeddings, type AuditKindRow } from "../_shared/embeddingAudit.ts";
import {
  EmbeddingProviderConfigError,
  isEmbeddingStale,
  resolveEmbeddingProvider,
  toVectorLiteral,
  type EmbeddingProvider,
  type EmbeddingUsage,
} from "../_shared/embeddings.ts";

/**
 * Embedding endpoint for #600 (grounding the quest-hook generator and the
 * Chronicler recap generator, and whatever follows them, in the DM's own
 * NPCs/factions/locations/notes) — the entity generalisation of
 * embed-monsters/index.ts (#595). Same two modes, same reasons, retargeted at
 * npc_embeddings / faction_embeddings / location_embeddings / note_embeddings
 * / item_embeddings / library_item_embeddings / quest_embeddings (created by the migrations
 * alongside these stories) via the ENTITIES registry below instead of
 * embed-monsters' library/custom split. `note` was added by the Chronicler's
 * story (20260804000001) on top of the npc/faction/location trio #600's
 * quest-hook story introduced first (20260803000004); `item` and
 * `library_item` by the loot-table generator (#602, 20260805000005) —
 * `quest` by campaign-wide semantic search (#599, search-campaign) --
 * everything below this registry (single-mode ownership check, batch admin
 * scan) generalises across every entity kind without change:
 *
 *   mode: "batch"  — admin-gated backfill/repair for one entity kind at a
 *                    time, driven by repeated calls (see `remaining`). The
 *                    only mode shared-content kinds support.
 *   mode: "single" — embed-on-write for one of the caller's own npcs,
 *                    factions, locations, notes, items or quests, called
 *                    fire-and-forget after create/save.
 *   mode: "many"   — the same for up to 100 of the caller's own rows in ONE
 *                    provider call (#972), for bulk creates and the
 *                    "index everything" button. Authorized per row; a foreign
 *                    id is reported, not fatal. The rate limit is charged one
 *                    unit per stale row, atomically (check_rate_limit p_cost).
 *   mode: "audit"  — read-only (#848): for one campaign, which of the caller's
 *                    own rows have no vector or an out-of-date one, per kind.
 *                    Makes no provider call, so it is neither rate-limited nor
 *                    recorded; the client then repairs with "many".
 *
 * NOT CHARGED, BUT RECORDED: same accounting story as embed-monsters —
 * embedding is infrastructure for retrieval, not a user-facing generation in
 * its own right, so every provider call goes through `recordFreeGeneration()`
 * with delta 0 and the real model/provider/input_tokens, generation type
 * "entity_embedding" (must be seeded at 0 credits in
 * `ai_generation_credit_costs` by the side-table migration, same as
 * "monster_embedding" was for #595). The platform key paid for this call, so it is a free line. A
 * call that wrote no ledger row would be invisible spend. Batch mode writes
 * ONE row per invocation (summed tokens across the whole batch), not one per
 * row. Single mode writes one row per actual embed, and none at all when the
 * unchanged-hash/model short-circuit fires.
 *
 * Rate limited on its own `entity_embedding` bucket rather than the shared
 * `ai_generation` one, and counted past the unchanged-hash short-circuit so it
 * bounds embeddings actually bought — see embed-monsters/index.ts and
 * _shared/rate-limit.ts for the reasoning, which is identical.
 */

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// ── Entity registry ──────────────────────────────────────────────────────

type EntityKind = "npc" | "faction" | "location" | "note" | "item" | "library_item" | "quest" | "canon";

interface EntityConfig {
  table: "npcs" | "factions" | "locations" | "notes" | "items" | "library_items" | "quests" | "canon_entries";
  // Only the columns the entity's builder reads, plus id/user_id/updated_at
  // -- a plain `select("*")` would pull stat_block/portrait_url/map_pins/etc
  // for nothing, on every row, on every batch scan.
  select: string;
  sideTable:
    | "npc_embeddings" | "faction_embeddings" | "location_embeddings"
    | "note_embeddings" | "item_embeddings" | "library_item_embeddings" | "quest_embeddings" | "canon_embeddings";
  /** FK column on the side table pointing back at the main table's id. */
  idColumn: "npc_id" | "faction_id" | "location_id" | "note_id" | "item_id" | "library_item_id" | "quest_id" | "entry_id";
  /**
   * False for shared/admin-owned content that has no `user_id` column, which
   * makes mode: "single" (embed-on-write, authorized by row.user_id ===
   * auth.uid()) inapplicable -- there is no owner to compare against, and
   * "any authenticated user may embed shared content on demand" is not a
   * trade worth making for a corpus that only changes on an admin import.
   * Those kinds are batch-only: the admin backfill covers them, exactly as it
   * does for library monsters via embed-monsters. Defaults to true.
   */
  supportsSingle?: boolean;
  /**
   * Row -> embed text. Wraps the corresponding buildXEmbedText() with the
   * row->EmbeddableX field mapping, so every entry in this registry shares
   * one signature (Record<string, unknown> -> string) despite the four
   * builders taking four different, non-overlapping input shapes -- the
   * same reason embed-monsters' TARGET_CONFIG routes both its targets
   * through one shared row shape rather than typing `build` per-target.
   */
  build: (row: Record<string, unknown>, ties?: TieExtras, nameOf?: MentionNameOf) => string;
  /**
   * The rich-text fields of a row that may hold @mentions (stored without a name, #932). `buildTexts` reads their true
   * names once per campaign and hands `build` a `nameOf`, so a mention is embedded as the name it points at. Requires
   * `campaign_id` in the select.
   */
  richTextOf?: (row: Record<string, unknown>) => (string | null)[];
  /**
   * Set for the kinds whose text carries World Web ties (#1084). Every caller
   * of `build` goes through `buildTexts`, which loads the ties first, so the
   * single, many, audit and batch paths cannot build different text for one row.
   */
  tieKind?: TieSubjectKind;
}

const ENTITIES: Record<EntityKind, EntityConfig> = {
  npc: {
    table: "npcs",
    select: "id, user_id, campaign_id, updated_at, location_id, name, race, occupation, alignment, tags, appearance, personality, backstory",
    tieKind: "npc",
    sideTable: "npc_embeddings",
    idColumn: "npc_id",
    build: (row, ties) =>
      buildNpcEmbedText({
        ...ties,
        name: row.name as string,
        race: (row.race as string | null) ?? null,
        occupation: (row.occupation as string | null) ?? null,
        alignment: (row.alignment as string | null) ?? null,
        tags: row.tags as string[],
        appearance: (row.appearance as string | null) ?? null,
        personality: (row.personality as string | null) ?? null,
        backstory: (row.backstory as string | null) ?? null,
      }),
  },
  faction: {
    table: "factions",
    select: "id, user_id, campaign_id, updated_at, seat_location_id, name, faction_type, alignment, tags, description",
    tieKind: "faction",
    sideTable: "faction_embeddings",
    idColumn: "faction_id",
    build: (row, ties) =>
      buildFactionEmbedText({
        ...ties,
        name: row.name as string,
        faction_type: (row.faction_type as string | null) ?? null,
        alignment: (row.alignment as string | null) ?? null,
        tags: row.tags as string[],
        description: (row.description as string | null) ?? null,
      }),
  },
  location: {
    table: "locations",
    select: "id, user_id, campaign_id, updated_at, name, location_type, tags, player_summary, description",
    tieKind: "location",
    sideTable: "location_embeddings",
    idColumn: "location_id",
    build: (row, ties) =>
      buildLocationEmbedText({
        ...ties,
        name: row.name as string,
        location_type: row.location_type as string,
        tags: row.tags as string[],
        player_summary: (row.player_summary as string | null) ?? null,
        description: (row.description as string | null) ?? null,
      }),
  },
  note: {
    table: "notes",
    select: "id, user_id, campaign_id, updated_at, title, tags, content, session:campaign_sessions!notes_session_id_fkey(number)",
    sideTable: "note_embeddings",
    idColumn: "note_id",
    build: (row) =>
      buildNoteEmbedText({
        title: row.title as string,
        session_number: (row.session as { number: number | null } | null)?.number ?? null,
        tags: row.tags as string[],
        content: (row.content as string | null) ?? null,
      }),
  },
  // The DM's own vault (#602). Same builder as library_item below -- one
  // format across both corpora so loot retrieval ranks a homebrew sword and a
  // library sword against the same query on the same terms.
  item: {
    table: "items",
    select: "id, user_id, campaign_id, updated_at, name, item_type, rarity, subtype, requires_attunement, attunement_requirements, cost, tags, description",
    sideTable: "item_embeddings",
    idColumn: "item_id",
    tieKind: "item",
    build: (row, ties) => buildItemEmbedText({ ...toEmbeddableItem(row), ties: ties?.ties }),
  },
  // Shared content: no user_id, so batch-only (see supportsSingle). 1,717 rows
  // today, changed only by an admin import, so a nightly-ish backfill is the
  // right cadence for it -- there is no "the DM just saved this" moment to
  // hook.
  library_item: {
    table: "library_items",
    select: "id, updated_at, name, item_type, rarity, subtype, requires_attunement, attunement_requirements, cost, tags, description",
    sideTable: "library_item_embeddings",
    idColumn: "library_item_id",
    supportsSingle: false,
    build: (row) => buildItemEmbedText(toEmbeddableItem(row)),
  },
  // The DM's quests (#599). One vector per quest, folding in its objectives
  // and beat titles (buildQuestEmbedText), so the select pulls both as embedded
  // relations. `status` is deliberately not selected: it changes in play and
  // is not part of the text. Archived beats (archive_quest_beat sets
  // kind = 'archived' rather than deleting the row) are dropped here: they
  // have left the story, so their prose must not steer search to the quest.
  quest: {
    table: "quests",
    select: "id, user_id, campaign_id, updated_at, title, tags, summary, objectives:quest_objectives(description, sort_order), beats:quest_beats!quest_beats_quest_campaign_fkey(id, title, created_at, kind)",
    sideTable: "quest_embeddings",
    idColumn: "quest_id",
    build: (row) =>
      buildQuestEmbedText({
        title: row.title as string,
        tags: row.tags as string[],
        summary: (row.summary as string | null) ?? null,
        objectives: row.objectives as { description: string; sort_order: number }[],
        beats: (row.beats as { id: string; title: string; created_at: string; kind: string }[])
          .filter((beat) => beat.kind !== "archived"),
      }),
  },
  // The campaign's canon (#1226). One vector per entry; a lore entry folds in its passages (buildCanonEmbedText).
  // Every part is embedded, secrets included: the DM's own search reads them, and the Narrator's lookup is the one
  // that never asks for `secret` (match_campaign_canon's parts).
  canon: {
    table: "canon_entries",
    select: "id, user_id, campaign_id, updated_at, part, title, wants, body, passages:canon_lore_passages(id, sort_order, title, body), character:party_members(name)",
    sideTable: "canon_embeddings",
    idColumn: "entry_id",
    richTextOf: (row) => [
      (row.body as string | null) ?? null,
      ...(row.passages as { body: string | null }[]).map((p) => p.body),
    ],
    build: (row, _ties, nameOf) =>
      buildCanonEmbedText({
        part: row.part as string,
        title: row.title as string,
        wants: (row.wants as string | null) ?? null,
        body: (row.body as string | null) ?? null,
        passages: row.passages as { id: string; sort_order: number; title: string; body: string | null }[],
        character: (row.character as { name: string } | null)?.name ?? null,
      }, nameOf),
  },
};

const ENTITY_KINDS = Object.keys(ENTITIES) as EntityKind[];

/** Kinds whose campaign rows also need the caller to be a DM there, not just
 * the row's author: see handleSingle. Each must select `campaign_id`. */
const CAMPAIGN_GATED: ReadonlySet<EntityKind> = new Set(["note", "quest", "canon"]);

function isEntityKind(value: unknown): value is EntityKind {
  return typeof value === "string" && (ENTITY_KINDS as string[]).includes(value);
}

/** Shared row -> EmbeddableItem mapping: `items` and `library_items` carry the
 * same column names for every field the builder reads, so one mapper serves
 * both registry entries. */
function toEmbeddableItem(row: Record<string, unknown>): Parameters<typeof buildItemEmbedText>[0] {
  return {
    name: row.name as string,
    item_type: row.item_type as string,
    rarity: row.rarity as string,
    subtype: (row.subtype as string | null) ?? null,
    requires_attunement: row.requires_attunement === true,
    attunement_requirements: (row.attunement_requirements as string | null) ?? null,
    cost: (row.cost as string | null) ?? null,
    tags: row.tags as string[],
    description: (row.description as string | null) ?? null,
  };
}

/** The true names behind the @mentions in `rows`' rich text, one `nameOf` per campaign (each read scoped to its campaign). */
async function loadMentionNamesByCampaign(
  richTextOf: (row: Record<string, unknown>) => (string | null)[],
  rows: readonly Record<string, unknown>[],
): Promise<Map<string, MentionNameOf>> {
  const byCampaign = new Map<string, MentionKey[]>();
  for (const row of rows) {
    const campaignId = row.campaign_id as string;
    const list = byCampaign.get(campaignId) ?? [];
    for (const text of richTextOf(row)) list.push(...collectMentions(text, { skipSecrets: false }));
    byCampaign.set(campaignId, list);
  }
  const out = new Map<string, MentionNameOf>();
  for (const [campaignId, mentions] of byCampaign) out.set(campaignId, await loadMentionNames(admin, campaignId, mentions));
  return out;
}

/**
 * Embed text for every row, id -> text, with World Web ties loaded in bulk for
 * the kinds that carry them. The one door to `config.build`: the stale scan,
 * single, many and audit all come through here, so a row has exactly one text
 * whichever path asks (the backfill finds a row stale only if it hashes what
 * embed-on-write would have written).
 */
async function buildTexts(config: EntityConfig, rows: readonly Record<string, unknown>[]): Promise<Map<string, string>> {
  const ties = config.tieKind
    ? await loadTieExtras(admin, config.tieKind, rows.map((r) => ({
        id: r.id as string,
        location_id: (r.location_id as string | null | undefined) ?? null,
        seat_location_id: (r.seat_location_id as string | null | undefined) ?? null,
      })))
    : null;
  const names = config.richTextOf ? await loadMentionNamesByCampaign(config.richTextOf, rows) : null;
  const texts = new Map<string, string>();
  for (const row of rows) {
    const id = row.id as string;
    texts.set(id, config.build(row, ties?.get(id), names?.get(row.campaign_id as string)));
  }
  return texts;
}

const DEFAULT_BATCH_LIMIT = 100;
const MAX_BATCH_LIMIT = 500;

function clampBatchLimit(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return DEFAULT_BATCH_LIMIT;
  return Math.min(Math.floor(raw), MAX_BATCH_LIMIT);
}

interface StoredEmbeddingRow {
  source_hash: string;
  embedding_model: string;
}

// A plain .select() can be silently capped by the project's configured
// PostgREST max-rows setting -- explicit range-paginated reads are the only
// way to guarantee every row is seen regardless of that setting (same
// reasoning as embed-monsters' fetchAllSourceRows/fetchAllStoredMeta).
const PAGE_SIZE = 1000;

/** All rows of `config.table`, paginated, using exactly `config.select`. */
async function fetchAllSourceRows(config: EntityConfig): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await admin
      .from(config.table)
      .select(config.select)
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Failed to read ${config.table}: ${error.message}`);
    // `config.select` is a runtime string, not a literal, so supabase-js
    // can't infer a row type from it and falls back to `GenericStringError`
    // -- same situation as generate-quest.ts's `recentRows` cast, and the
    // same `unknown`-first escape hatch TS itself suggests for it.
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

/** All stored embedding metadata (hash + model, not the vector itself) for
 * `config.sideTable`, keyed by main-table id. Paginated for the same reason
 * as `fetchAllSourceRows`. */
async function fetchAllStoredMeta(config: EntityConfig): Promise<Map<string, StoredEmbeddingRow>> {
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

/** Scans the whole entity table and returns rows needing a fresh embedding
 * (missing, changed text, or a different embedding_model than `provider`'s —
 * see isEmbeddingStale), alongside the total row count scanned. */
async function findStaleCandidates(
  kind: EntityKind,
  provider: EmbeddingProvider,
): Promise<{ stale: Candidate[]; scanned: number }> {
  const config = ENTITIES[kind];
  const [rows, storedById] = await Promise.all([fetchAllSourceRows(config), fetchAllStoredMeta(config)]);

  // Rows whose campaign chose No AI are never embedded, by the backfill either. Shared rows have no campaign.
  const may = await embeddable(admin, "embed-content", rows as GatedRow[]);
  const allowedRows = rows.filter((row) => may(row as GatedRow));
  const texts = await buildTexts(config, allowedRows);
  const stale: Candidate[] = [];
  for (const row of allowedRows) {
    const id = row.id as string;
    const text = texts.get(id)!;
    const hash = await entityEmbedHash(text);
    const stored = storedById.get(id) ?? null;
    if (isEmbeddingStale(stored, { sourceHash: hash, model: provider.model })) {
      stale.push({ id, text, hash });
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
      return json({ error: "embedding_provider_unavailable", detail: e.message }, 503);
    }
    throw e;
  }
}

// ── Batch mode ────────────────────────────────────────────────────────────

/** Shared 400 body for an unknown `entity`, listing what IS accepted so the
 * message never drifts from the registry as kinds are added. */
function invalidEntityResponse(): Response {
  return json({ error: `Invalid entity -- must be one of ${ENTITY_KINDS.join(", ")}` }, 400);
}

async function handleBatch(body: { entity?: unknown; limit?: unknown }, adminUserId: string): Promise<Response> {
  const entity = body.entity;
  if (!isEntityKind(entity)) return invalidEntityResponse();
  const limit = clampBatchLimit(body.limit);

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  let stale: Candidate[], scanned: number;
  try {
    ({ stale, scanned } = await findStaleCandidates(entity, provider));
  } catch (e) {
    console.error("embed-content batch scan failed:", e);
    return json({ error: e instanceof Error ? e.message : "Failed to scan for stale embeddings" }, 500);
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
    console.error("embed-content batch embed failed:", e);
    return json({ error: e instanceof Error ? e.message : "Embedding failed" }, 502);
  }

  // Real provider spend was just incurred, regardless of whether the DB
  // write below succeeds -- record it now. ONE row for the whole batch
  // (summed input tokens), not one per row -- see the module doc.
  await recordFreeGeneration(admin, adminUserId, "entity_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

  const config = ENTITIES[entity];
  const upsertRows = candidates.map((c, i) => ({
    [config.idColumn]: c.id,
    embedding: toVectorLiteral(vectors[i]),
    embedding_model: provider.model,
    source_hash: c.hash,
  }));

  // A few rows per statement: see embeddingUpsert.ts for the timeout this avoids.
  const { error: upsertError } = await upsertEmbeddingsInChunks(admin, config.sideTable, upsertRows, config.idColumn);
  if (upsertError) {
    console.error(`embed-content batch upsert failed (${config.sideTable}):`, upsertError.message);
    return json({ error: "Failed to store embeddings" }, 500);
  }

  return json({ processed: candidates.length, skipped, remaining });
}

/** Shared front door of the per-user modes: bearer token -> verified user,
 * suspended accounts refused, child accounts skipped with a 200 (see below). */
async function authenticateWriter(req: Request): Promise<{ id: string } | Response> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Unauthorized" }, 401);

  const caller = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user) return json({ error: "Unauthorized" }, 401);

  if (await isAccountSuspended(admin, user.id)) return suspendedResponse();

  // The per-user modes run fire-and-forget after a save, so a child is skipped with
  // a 200 rather than refused: a 403 would surface as nothing the child could
  // act on, and a child never queries retrieval anyway. A failed lookup is
  // refused, though, not waved through: embedding is free, so no credit or Pro
  // check further down would stop a child's text reaching the provider.
  let child = false;
  try {
    child = await isChildAccount(admin, user.id);
  } catch (e) {
    console.error("embed-content: child-account check failed:", e);
    return json({ error: "account_check_failed" }, 503);
  }
  if (child) return json({ skipped: "child_account" }, 200);

  return user;
}

/** Of `campaignIds`, the ones `userId` owns or is a `dm` member of. Two reads
 * for the whole set, whatever its size. */
async function dmCampaignIds(campaignIds: string[], userId: string): Promise<Set<string>> {
  const [owned, members] = await Promise.all([
    admin.from("campaigns").select("id").in("id", campaignIds).eq("user_id", userId),
    admin.from("campaign_members").select("campaign_id").in("campaign_id", campaignIds).eq("user_id", userId).eq("role", "dm"),
  ]);
  if (owned.error) throw new Error(`Failed to read campaigns: ${owned.error.message}`);
  if (members.error) throw new Error(`Failed to read campaign_members: ${members.error.message}`);
  const ids = new Set<string>();
  for (const r of owned.data ?? []) ids.add(r.id as string);
  for (const r of members.data ?? []) ids.add(r.campaign_id as string);
  return ids;
}

// ── Single mode ───────────────────────────────────────────────────────────

async function handleSingle(req: Request, body: { entity?: unknown; id?: unknown }): Promise<Response> {
  const entity = body.entity;
  if (!isEntityKind(entity)) return invalidEntityResponse();
  // Shared content has no owner to authorize against -- see EntityConfig's
  // supportsSingle. Rejected rather than silently no-op'd so a future
  // embed-on-write wiring mistake surfaces as a 400 in the caller's console
  // instead of as quietly missing vectors.
  if (ENTITIES[entity].supportsSingle === false) {
    return json({ error: `Entity '${entity}' is batch-only -- it has no per-user write path` }, 400);
  }
  const id = body.id;
  if (typeof id !== "string" || !id) return json({ error: "Missing id" }, 400);

  const gate = await authenticateWriter(req);
  if (gate instanceof Response) return gate;
  const user = gate;

  const config = ENTITIES[entity];
  const { data: rowData, error: rowError } = await admin
    .from(config.table)
    .select(config.select)
    .eq("id", id)
    .maybeSingle();
  if (rowError) {
    console.error(`embed-content single lookup failed (${config.table}):`, rowError.message);
    return json({ error: `Failed to load ${entity}` }, 500);
  }
  const row = rowData as Record<string, unknown> | null;
  if (!row) return json({ error: `${entity} not found` }, 404);

  // The whole authorization story for this mode: a DM may only trigger
  // embedding for their own npc/faction/location, never someone else's, even
  // though the service-role client above bypasses RLS. Never trust a
  // caller-supplied user id -- identity comes only from the verified bearer
  // token.
  if ((row.user_id as string) !== user.id) return json({ error: "Forbidden" }, 403);

  // Campaign notes feed the Chronicle's server-side retrieval corpus. Row
  // ownership alone is insufficient here: the legacy notes policy allowed a
  // player to attach their own row to any known campaign id. Require DM access
  // before allowing that row into the campaign's embedding corpus. Global
  // notes remain private to their owner and need no campaign-role check.
  // Quests carry the same rule for a different reason (#599): RLS lets only a
  // DM write a campaign quest, but a DM who has since been demoted still owns
  // the rows they wrote there, and must not keep feeding that campaign's
  // search corpus.
  if (CAMPAIGN_GATED.has(entity) && typeof row.campaign_id === "string") {
    if (!(await dmCampaignIds([row.campaign_id], user.id)).has(row.campaign_id)) return json({ error: "Forbidden" }, 403);
  }

  // The campaign chose No AI: nothing of it is sent to a provider.
  let may: boolean;
  try {
    may = (await embeddable(admin, "embed-content", [row as GatedRow]))(row as GatedRow);
  } catch (e) {
    console.error("embed-content single AI choice check failed:", e);
    return json({ error: "Failed to check the campaign's AI choice" }, 500);
  }
  if (!may) return json({ embedded: false, entity, id, reason: "ai_off" });

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  const text = (await buildTexts(config, [row])).get(id)!;
  const hash = await entityEmbedHash(text);

  const { data: existingData, error: existingError } = await admin
    .from(config.sideTable)
    .select("source_hash, embedding_model")
    .eq(config.idColumn, id)
    .maybeSingle();
  if (existingError) {
    console.error(`embed-content single stored-meta lookup failed (${config.sideTable}):`, existingError.message);
    return json({ error: "Failed to load existing embedding" }, 500);
  }
  const stored = existingData as StoredEmbeddingRow | null;

  // Short-circuit: no API call, no write, when nothing has actually changed.
  if (!isEmbeddingStale(stored, { sourceHash: hash, model: provider.model })) {
    return json({ embedded: false, entity, id, source_hash: hash, reason: "unchanged" });
  }

  // Rate limit here rather than at the top of the handler, and this placement
  // is the whole point: most saves reach the short-circuit above and make no
  // provider call at all, so counting *requests* would burn a DM's daily
  // allowance on work that costs nothing. Counting past this line means the
  // bucket measures embeddings actually bought, which is what the number in
  // RATE_LIMITS claims to bound.
  //
  // Its own bucket, not `ai_generation` — see rate-limit.ts for why sharing
  // that one would spend a DM's generation budget on a background save.
  if (!(await checkRateLimit(admin, user.id, "entity_embedding"))) {
    return json({ error: "rate_limited", entity, id }, 429);
  }

  let vectors: number[][];
  let usage: EmbeddingUsage;
  try {
    ({ vectors, usage } = await provider.embed([text]));
  } catch (e) {
    console.error("embed-content single embed failed:", e);
    return json({ error: e instanceof Error ? e.message : "Embedding failed" }, 502);
  }

  // One row per actual embed -- the short-circuit above already returned
  // before this point when there was nothing to log. Platform-paid, charged
  // to nobody -- see recordFreeGeneration's note.
  await recordFreeGeneration(admin, user.id, "entity_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

  const { error: upsertError } = await admin.from(config.sideTable).upsert({
    [config.idColumn]: id,
    embedding: toVectorLiteral(vectors[0]),
    embedding_model: provider.model,
    source_hash: hash,
  }, { onConflict: config.idColumn });
  if (upsertError) {
    console.error(`embed-content single upsert failed (${config.sideTable}):`, upsertError.message);
    return json({ error: "Failed to store embedding" }, 500);
  }

  return json({ embedded: true, entity, id, source_hash: hash });
}

// ── Many mode ─────────────────────────────────────────────────────────────

async function handleMany(req: Request, body: { entity?: unknown; ids?: unknown }): Promise<Response> {
  const entity = body.entity;
  if (!isEntityKind(entity)) return invalidEntityResponse();
  const config = ENTITIES[entity];
  if (config.supportsSingle === false) {
    return json({ error: `Entity '${entity}' is batch-only -- it has no per-user write path` }, 400);
  }
  const parsed = parseManyIds(body.ids);
  if ("error" in parsed) return json({ error: parsed.error }, parsed.status);
  const { ids } = parsed;

  const gate = await authenticateWriter(req);
  if (gate instanceof Response) return gate;
  const user = gate;

  const { data: rowData, error: rowError } = await admin.from(config.table).select(config.select).in("id", ids);
  if (rowError) {
    console.error(`embed-content many lookup failed (${config.table}):`, rowError.message);
    return json({ error: `Failed to load ${entity} rows` }, 500);
  }
  const rows = (rowData ?? []) as unknown as (Record<string, unknown> & OwnedRow)[];

  // Per row, never per batch: ownership is the whole authorization story (see
  // handleSingle), and notes inside a campaign also need DM access, resolved
  // once per distinct campaign rather than once per row.
  // Only notes and quests carry the campaign rule (as in handleSingle); every
  // other entity passes null, so no campaign column can forbid its rows.
  let dmCampaigns: Set<string> | null = null;
  try {
    if (CAMPAIGN_GATED.has(entity)) {
      const campaignIds = campaignIdsToCheck(rows, user.id);
      dmCampaigns = campaignIds.length > 0 ? await dmCampaignIds(campaignIds, user.id) : new Set();
    }
  } catch (e) {
    console.error("embed-content many campaign check failed:", e);
    return json({ error: "Failed to check campaign access" }, 500);
  }
  const authorised = authorizeRows(ids, rows, user.id, dmCampaigns);
  const { forbidden, notFound } = authorised;
  let may: (row: GatedRow) => boolean;
  try {
    may = await embeddable(admin, "embed-content", authorised.allowed as GatedRow[]);
  } catch (e) {
    console.error("embed-content many AI choice check failed:", e);
    return json({ error: "Failed to check the campaign's AI choice" }, 500);
  }
  const allowed = authorised.allowed.filter((r) => may(r as GatedRow));
  // `off`: rows left alone because their campaign chose No AI. Handled, not failed.
  const off = authorised.allowed.filter((r) => !may(r as GatedRow)).map((r) => r.id);
  const result = { embedded: [] as string[], unchanged: [] as string[], off, forbidden, notFound };
  if (allowed.length === 0) return json(result);

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  const { data: storedData, error: storedError } = await admin
    .from(config.sideTable)
    .select(`${config.idColumn}, source_hash, embedding_model`)
    .in(config.idColumn, allowed.map((r) => r.id));
  if (storedError) {
    console.error(`embed-content many stored-meta lookup failed (${config.sideTable}):`, storedError.message);
    return json({ error: "Failed to load existing embeddings" }, 500);
  }
  const storedById = new Map<string, StoredEmbeddingRow>();
  for (const s of (storedData ?? []) as Record<string, unknown>[]) {
    storedById.set(s[config.idColumn] as string, {
      source_hash: s.source_hash as string,
      embedding_model: s.embedding_model as string,
    });
  }

  const stale: Candidate[] = [];
  const texts = await buildTexts(config, allowed);
  for (const row of allowed) {
    const text = texts.get(row.id)!;
    const hash = await entityEmbedHash(text);
    if (isEmbeddingStale(storedById.get(row.id) ?? null, { sourceHash: hash, model: provider.model })) {
      stale.push({ id: row.id, text, hash });
    } else {
      result.unchanged.push(row.id);
    }
  }
  // Nothing stale: no rate-limit spend, same as single mode's short-circuit.
  if (stale.length === 0) return json(result);

  // One unit per embedding actually bought, charged whole: a batch that does
  // not fit is refused rather than partly done, so the client can stop.
  if (!(await checkRateLimit(admin, user.id, "entity_embedding", stale.length))) {
    return json({ error: "rate_limited", entity }, 429);
  }

  let vectors: number[][];
  let usage: EmbeddingUsage;
  try {
    ({ vectors, usage } = await provider.embed(stale.map((c) => c.text)));
  } catch (e) {
    console.error("embed-content many embed failed:", e);
    return json({ error: e instanceof Error ? e.message : "Embedding failed" }, 502);
  }

  // ONE ledger row with the summed tokens, as batch mode records it.
  await recordFreeGeneration(admin, user.id, "entity_embedding", {
    model: provider.model,
    provider: usage.provider,
    input_tokens: usage.input_tokens,
  });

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
    console.error(`embed-content many upsert failed (${config.sideTable}):`, upsertError.message);
    return json({ error: "Failed to store embeddings", ...result }, 500);
  }
  return json(result);
}

// ── Audit mode ────────────────────────────────────────────────────────────

/** Ids per `.in()` request: keeps the URL well under the gateway's length cap. */
const AUDIT_ID_CHUNK = 200;

/** The caller's own rows in one campaign for one kind, paginated. Only the
 * caller's: "many" (the repair the client runs next) authorizes
 * `row.user_id === caller`, so listing a co-DM's rows would be a nag with no
 * remedy. */
async function fetchCampaignRows(
  config: EntityConfig,
  campaignId: string,
  userId: string,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await admin
      .from(config.table)
      .select(config.select)
      .eq("campaign_id", campaignId)
      .eq("user_id", userId)
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Failed to read ${config.table}: ${error.message}`);
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

/** Stored hash + model for just `ids`, in chunks. */
async function fetchStoredMetaFor(config: EntityConfig, ids: string[]): Promise<Map<string, StoredEmbeddingRow>> {
  const map = new Map<string, StoredEmbeddingRow>();
  for (let i = 0; i < ids.length; i += AUDIT_ID_CHUNK) {
    const { data, error } = await admin
      .from(config.sideTable)
      .select(`${config.idColumn}, source_hash, embedding_model`)
      .in(config.idColumn, ids.slice(i, i + AUDIT_ID_CHUNK));
    if (error) throw new Error(`Failed to read ${config.sideTable}: ${error.message}`);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      map.set(row[config.idColumn] as string, {
        source_hash: row.source_hash as string,
        embedding_model: row.embedding_model as string,
      });
    }
  }
  return map;
}

async function auditKind(kind: EntityKind, campaignId: string, userId: string, model: string): Promise<AuditKindRow> {
  const config = ENTITIES[kind];
  const rows = await fetchCampaignRows(config, campaignId, userId);
  const stored = await fetchStoredMetaFor(config, rows.map((r) => r.id as string));
  const texts = await buildTexts(config, rows);
  const fresh = await Promise.all(
    rows.map(async (row) => ({ id: row.id as string, hash: await entityEmbedHash(texts.get(row.id as string)!) })),
  );
  return { kind, ...classifyEmbeddings(fresh, stored, model) };
}

/** Per-campaign "what needs indexing" scan behind the AI-settings card and the
 * dashboard banner (#841/#848). Gated on the campaign's DM role; a missing
 * campaign and a non-DM both answer the same 403 so existence does not leak.
 * No rate-limit check and no ledger row: nothing here calls the provider
 * (resolvePlatformProvider only reads config), it just hashes text. */
async function handleAudit(req: Request, body: { campaign_id?: unknown }): Promise<Response> {
  if (typeof body.campaign_id !== "string" || body.campaign_id.length === 0) {
    return json({ error: "campaign_id is required" }, 400);
  }
  const campaignId = body.campaign_id;

  const gate = await authenticateWriter(req);
  if (gate instanceof Response) return gate;
  const user = gate;

  const { data: campaign, error: campaignError } = await admin
    .from("campaigns")
    .select("id, user_id, ai_level")
    .eq("id", campaignId)
    .maybeSingle();
  if (campaignError) {
    console.error("embed-content audit campaign lookup failed:", campaignError.message);
    return json({ error: "Failed to load campaign" }, 500);
  }
  if (!campaign || !(await isCampaignDm(admin, campaign, user.id))) {
    return json({ error: "Forbidden" }, 403);
  }

  // library_item is shared content with no campaign or author to scope to.
  const kinds = ENTITY_KINDS.filter((k) => ENTITIES[k].supportsSingle !== false);
  // At No AI nothing is missing from the index, because nothing belongs in it.
  if (!allowsCall(campaign.ai_level, "embed-content")) {
    return json({ kinds: kinds.map((kind) => ({ kind, missing: [], outdated: [] })) });
  }

  const provider = await resolvePlatformProvider();
  if (provider instanceof Response) return provider;

  try {
    const result = await Promise.all(kinds.map((k) => auditKind(k, campaignId, user.id, provider.model)));
    return json({ kinds: result });
  } catch (e) {
    console.error("embed-content audit failed:", e);
    return json({ error: "Failed to audit embeddings" }, 500);
  }
}

// ── Handler ───────────────────────────────────────────────────────────────

serve(withCors(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Unauthorized" }, 401);

  let body: { mode?: unknown; entity?: unknown; id?: unknown; ids?: unknown; limit?: unknown; campaign_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (body.mode === "batch") {
    const gate = await requireAdmin(req);
    if (gate instanceof Response) return gate;
    if (await isAccountSuspended(admin, gate.id)) return suspendedResponse();
    return handleBatch(body, gate.id);
  }

  if (body.mode === "single") {
    return handleSingle(req, body);
  }

  if (body.mode === "many") {
    return handleMany(req, body);
  }

  if (body.mode === "audit") {
    return handleAudit(req, body);
  }

  return json({ error: "Invalid mode -- must be 'batch', 'single', 'many' or 'audit'" }, 400);
}));
