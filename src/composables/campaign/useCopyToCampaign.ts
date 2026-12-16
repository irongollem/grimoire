import { useMutation, useQueryClient } from "@tanstack/vue-query";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { fromDynamicTable } from "@/lib/supabaseDynamic";
import { useInvalidateQuota } from "@/composables/billing/useQuota";
import { queueEmbeddings, type EmbedManyEntity } from "@/lib/queueEmbeddings";
import { chunkArray } from "@/lib/utils";
import { CONNECTIONS_KEY } from "@/lib/campaignLiveSync/registry";
import { BULK_SCOPE_QUERY_KEY, type BulkScopeTable } from "@/composables/campaign/useBulkCampaignScope";
import {
  buildCopyPlan,
  copySpeciesTraits,
  speciesTraitIds,
  buildCopySetPlan,
  JOIN_TABLES_FOR_ENTITY,
  joinRowReferencedIds,
  libraryReferencedIds,
  referencedIds,
  rollTableCopyIds,
  traitReferencedIds,
  type CopyJoinTable,
  type CopySetJoinRow,
  type DroppedReference,
  type ReferencedRow,
} from "@/lib/campaign/copyToCampaign";

/**
 * The copy-to-campaign mutation (#598, wave 1; reworked #875 wave 2 to fetch
 * sources once and plan per target purely — see `loadCopySources`/
 * `planCopyFor` below). Copies a selection of rows from one of the ten
 * bulk-scope tables into another campaign the account DMs (or into "every
 * campaign", targetCampaignId null). The planning — what to drop, what to
 * clear, what travels — lives in `copyToCampaign.ts`; this module only
 * fetches what that planner needs and performs the write.
 *
 * No migration backs this: RLS's INSERT `WITH CHECK` is
 * `auth.uid() = user_id AND (campaign_id IS NULL OR private.is_campaign_dm(campaign_id))`
 * on all ten tables (verified in production 14 Sep 2026), so an insert into
 * any campaign the account DMs already works.
 *
 * ## Batch copying npcs/factions (#885)
 *
 * Those two tables reference each other mostly through join tables
 * (`world_links`, `kin_links`, `npc_inventory`, `faction_npcs`), so a copy of them
 * has to see the whole selection at once rather than planning row by row —
 * see `copyToCampaign.ts`'s "Copying a batch" doc for the three rules this
 * follows. This module's job in that story is unchanged in kind, only in
 * shape: `loadCopySources` also fetches the batch's join rows and everything
 * *they* reference (`joinRowReferencedIds`); `planCopyFor` hands the whole
 * batch to `buildCopySetPlan` instead of looping `buildCopyPlan` per row; and
 * `copyToCampaign()` inserts the entity rows first, then the join rows — a
 * join row names an entity's *minted* id (see `buildCopySetPlan`'s idMap), so
 * it must not be inserted before that entity exists. The eight original
 * tables never produce a join row, so `linkPayloads` is always `{}` for them
 * and every step below is a no-op — their path is exactly what it was.
 */

/** A long `.in()` list travels in the URL — chunk exactly like
 *  useBulkCampaignScope's CHUNK_SIZE, so neither a source-row read nor a
 *  referenced-row lookup nor the insert itself trips a request-line limit. */
const CHUNK_SIZE = 200;

export interface LoadCopySourcesInput {
  table: BulkScopeTable;
  ids: readonly string[];
}

/** The two entity tables whose batches carry join rows — see the module
 *  docstring's "Batch copying npcs/factions" section. A plain `Set` rather
 *  than folding this into `JOIN_TABLES_FOR_ENTITY`'s own keys, because a
 *  runtime check needs an `unknown`-safe membership test and
 *  `JOIN_TABLES_FOR_ENTITY` is typed to require the narrowed key already. */
const JOIN_ENTITY_TABLES = new Set<BulkScopeTable>(["npcs", "factions"]);

/**
 * Everything a copy plan needs that does NOT depend on which target campaign
 * is picked: the source rows themselves, every row they reference (so
 * visibility in any candidate target is decidable locally, no further
 * fetch), and the account doing the copying. Fetched once when the dialog
 * opens; `planCopyFor` below can then be called synchronously for however
 * many times the DM changes the target picker.
 */
export interface CopySources {
  table: BulkScopeTable;
  sourceRows: Record<string, unknown>[];
  /** Join-table rows riding along with the batch — always empty for the
   *  eight tables that never produce one. See `JOIN_TABLES_FOR_ENTITY`. */
  joinRows: CopySetJoinRow[];
  /** The `class_features` rows a species' `features` map lists, to be copied with it; always empty for other tables. */
  traitRows: Record<string, unknown>[];
  referenced: ReadonlyMap<string, ReferencedRow>;
  userId: string;
}

export interface CopyPlanForTarget {
  payloads: Record<string, unknown>[];
  /** Join-table insert payloads, keyed by table — always `{}` for the eight
   *  tables that never produce one. See `buildCopySetPlan`. */
  linkPayloads: Partial<Record<CopyJoinTable, Record<string, unknown>[]>>;
  /** The species' own trait rows, inserted before the species they belong to; empty for every other table. */
  featurePayloads: Record<string, unknown>[];
  dropped: DroppedReference[];
}

/**
 * Shared-library content the copy carries that the TARGET campaign has not
 * enabled the source for. Not a drop — the rows travel and the reference is
 * intact; the target simply cannot look them up until the DM enables that
 * source in its settings. #598 asks for this to be reported rather than
 * silently broken, and reporting beats dropping because the fix is one toggle
 * away. Always empty when the target is "all campaigns": there is no one
 * campaign whose enabled sources could be consulted.
 */
export interface LibrarySourceNotice {
  /** The library rows in question, by name. */
  names: string[];
  /** The distinct sources to enable, by title — what the DM actually acts on. */
  sources: string[];
}

export interface CopyToCampaignInput {
  table: BulkScopeTable;
  /** Already-planned insert payloads for the chosen target, from `planCopyFor`. */
  payloads: Record<string, unknown>[];
  /** Already-planned join-row insert payloads, from `planCopyFor` — always
   *  `{}` for the eight tables that never produce one. */
  linkPayloads: Partial<Record<CopyJoinTable, Record<string, unknown>[]>>;
  /** The plan's trait rows for a species copy, from `planCopyFor`; omitted for every other table. */
  featurePayloads?: Record<string, unknown>[];
  /** The plan's own drop report, carried straight through to the result — the
   *  write does not change what was dropped, only whether it happened. */
  dropped: DroppedReference[];
  /** The plan's own unenabled-sources notice, carried straight through. */
  needsSources: LibrarySourceNotice | null;
}

export interface CopyToCampaignResult {
  copied: number;
  /** Join rows (relationships, memberships, …) inserted alongside the
   *  entities — always 0 for the eight tables that never produce one. Not
   *  folded into `copied`: those rows are not copies of anything the DM
   *  selected, they are the links between the copies, so a caller building a
   *  toast can say "3 NPCs (7 relationships)" rather than either inflating
   *  the headline count or silently dropping how many links travelled. */
  linked: number;
  dropped: DroppedReference[];
  needsSources: LibrarySourceNotice | null;
}

async function fetchRows(
  table: string,
  ids: readonly string[],
  columns: string,
  /** Column to match `ids` against. Defaults to the row's own id — every
   *  caller except the join-row fetch below wants that; a join row is looked
   *  up by one of ITS OWN foreign-key columns instead (`npc_id`,
   *  `related_npc_id`, …), because the ids in hand there are the batch's
   *  entity ids, not the join row's own id. */
  idColumn = "id",
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (const chunk of chunkArray(ids, CHUNK_SIZE)) {
    if (!chunk.length) continue;
    const { data, error } = await fromDynamicTable(table).select(columns).in(idColumn, chunk);
    if (error) throw error;
    // `table` and `columns` are both runtime strings (one of the ten
    // bulk-scope tables, one of the tables they reference, or a join table),
    // so supabase-js cannot infer a row shape here — the cast is genuinely
    // from `unknown`.
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
  }
  return rows;
}

/**
 * The join-table rows a batch of npcs/factions carries, per
 * `JOIN_TABLES_FOR_ENTITY`: one `.in(column, batchIds)` read per
 * `(joinTable, matchColumn)` pair, all fired concurrently — a two-column
 * match (an NPC-to-NPC relationship, a faction-to-faction relation) can
 * return the same row from both sides, so results are de-duplicated by the
 * join row's own id before returning. Empty, with no request at all, for
 * every other table (`JOIN_ENTITY_TABLES` guards the one call site).
 */
async function fetchJoinRowsForBatch(
  table: "npcs" | "factions",
  ids: readonly string[],
): Promise<CopySetJoinRow[]> {
  const reads = JOIN_TABLES_FOR_ENTITY[table].flatMap(({ table: joinTable, matchColumns }) =>
    matchColumns.map((column) =>
      fetchRows(joinTable, ids, "*", column).then((rows) => ({ joinTable, rows })),
    ),
  );
  const results = await Promise.all(reads);

  const byId = new Map<string, CopySetJoinRow>();
  for (const { joinTable, rows } of results) {
    for (const row of rows) {
      const rowId = row.id as string;
      if (!byId.has(rowId)) byId.set(rowId, { table: joinTable, row });
    }
  }
  return [...byId.values()];
}

/** One `id, name, campaign_id` lookup per referenced table, for the union of
 *  ids every source row's `referencedIds()` names, plus — for a batch that
 *  carries join rows — every id `joinRowReferencedIds()` names (a join row's
 *  endpoint can point outside the batch, e.g. a faction membership for an NPC
 *  the DM didn't select to copy; the visibility rule still needs a
 *  `ReferencedRow` for it). A 50-row selection still costs one request per
 *  distinct referenced table, not one per row. The per-table reads run
 *  concurrently: nothing here depends on another referenced table's result. */
async function resolveReferencedRows(
  table: BulkScopeTable,
  sourceRows: readonly Record<string, unknown>[],
  joinRows: readonly CopySetJoinRow[],
  traitRows: readonly Record<string, unknown>[],
): Promise<Map<string, ReferencedRow>> {
  const idsByTable = new Map<string, Set<string>>();
  const addAll = (byTable: Record<string, string[]>): void => {
    for (const [refTable, ids] of Object.entries(byTable)) {
      const set = idsByTable.get(refTable) ?? new Set<string>();
      for (const id of ids) set.add(id);
      idsByTable.set(refTable, set);
    }
  };
  for (const row of sourceRows) addAll(referencedIds(table, row));
  for (const { table: joinTable, row } of joinRows) addAll(joinRowReferencedIds(joinTable, row));
  // A species gives spells through its trait rows.
  addAll(traitReferencedIds(traitRows));

  const referenced = new Map<string, ReferencedRow>();
  const results = await Promise.all(
    [...idsByTable].map(([refTable, idSet]) => fetchRows(refTable, [...idSet], "id, name, campaign_id")),
  );
  for (const rows of results) {
    for (const r of rows) {
      referenced.set(r.id as string, {
        id: r.id as string,
        name: r.name as string,
        campaignId: r.campaign_id as string | null,
      });
    }
  }
  return referenced;
}

/**
 * Groups a batch's per-row drops by label into one report — a DM copying 20
 * items sees one "Linked spells — …" line naming everything that stayed
 * behind across the whole selection, not 20 near-duplicate lines.
 */
function mergeDropped(entries: readonly DroppedReference[]): DroppedReference[] {
  const byLabel = new Map<string, DroppedReference>();
  for (const entry of entries) {
    const existing = byLabel.get(entry.label);
    if (existing) {
      existing.names.push(...entry.names);
      existing.removedEntries = existing.removedEntries || entry.removedEntries;
    } else {
      byLabel.set(entry.label, {
        label: entry.label,
        names: [...entry.names],
        removedEntries: entry.removedEntries,
        entryNoun: entry.entryNoun,
      });
    }
  }
  return [...byLabel.values()];
}

/**
 * Fetches everything a copy plan needs that does not depend on the target
 * campaign: the source rows (`select *`) and every row they reference. Called
 * once when the copy dialog opens — `planCopyFor` can then run synchronously
 * for each target the DM tries in the picker, with no further request.
 */
export async function loadCopySources({ table, ids }: LoadCopySourcesInput): Promise<CopySources> {
  // The join-row read is independent of the source-row read (different
  // tables, different columns), so they fire together rather than one after
  // the other — `joinRows` is `[]` with no request at all for the eight
  // tables that never produce one.
  const [sourceRows, joinRows] = await Promise.all([
    fetchRows(table, ids, "*"),
    JOIN_ENTITY_TABLES.has(table) ? fetchJoinRowsForBatch(table as "npcs" | "factions", ids) : Promise.resolve([]),
  ]);
  const traitIds = table === "species" ? [...new Set(sourceRows.flatMap(speciesTraitIds))] : [];
  const traitRows = traitIds.length ? await fetchRows("class_features", traitIds, "*") : [];
  const referenced = await resolveReferencedRows(table, sourceRows, joinRows, traitRows);
  // The copy is owned by whoever is copying (see buildCopyPlan). No session
  // means no owner to give it, and RLS would reject the insert anyway — say
  // so here rather than letting a non-null assertion throw a TypeError two
  // frames later with nothing in it a reader can act on.
  const user = getCurrentUser();
  if (!user) throw new Error("Sign in again to copy content to another campaign.");
  return { table, sourceRows, joinRows, traitRows, referenced, userId: user.id };
}

/**
 * Pure: plans every source row's copy against one target campaign. No
 * fetching — `sources.referenced` already carries enough (each row's own
 * `campaignId`) to decide visibility in ANY target locally, which is what
 * lets this run synchronously every time the DM changes the picker.
 *
 * npcs/factions branch into `buildCopySetPlan` (#885): those two tables'
 * batches carry join rows that reference each other's *minted* ids, which
 * only a whole-batch planner can resolve — see the module docstring. The
 * other eight tables keep the original per-row loop unchanged; their
 * `linkPayloads` is always `{}`, because `sources.joinRows` is always `[]`
 * for them.
 */
export function planCopyFor(sources: CopySources, targetCampaignId: string | null): CopyPlanForTarget {
  const table = sources.table;
  if (table === "npcs" || table === "factions") {
    const entities = sources.sourceRows.map((row) => ({ table, row }));
    const setPlan = buildCopySetPlan(entities, sources.joinRows, targetCampaignId, sources.userId, sources.referenced);
    return {
      payloads: setPlan.payloads.map((p) => p.payload),
      linkPayloads: setPlan.linkPayloads,
      featurePayloads: [],
      dropped: setPlan.dropped,
    };
  }

  const payloads: Record<string, unknown>[] = [];
  const featurePayloads: Record<string, unknown>[] = [];
  const dropped: DroppedReference[] = [];
  const idMap = table === "roll_tables" ? rollTableCopyIds(sources.sourceRows) : undefined;
  for (const row of sources.sourceRows) {
    const plan = buildCopyPlan(sources.table, row, targetCampaignId, sources.userId, sources.referenced, idMap);
    if (sources.table === "species") {
      const own = copySpeciesTraits(plan.payload, sources.traitRows, targetCampaignId, sources.userId, sources.referenced);
      payloads.push(own.payload);
      featurePayloads.push(...own.rows);
      dropped.push(...own.dropped);
    } else {
      payloads.push(plan.payload);
    }
    dropped.push(...plan.dropped);
  }
  return { payloads, linkPayloads: {}, featurePayloads, dropped: mergeDropped(dropped) };
}

/**
 * Every shared-library row this copy carries whose source the target campaign
 * has not enabled. One read per kind of library row and one `campaign_enabled_sources`
 * read, all skipped when nothing in the selection points at library content, which
 * is the ordinary case. Stays async and per-target (unlike `planCopyFor`) because it
 * is the one part of the preview that genuinely depends on a fetch the target's own id gates.
 */
export async function resolveUnenabledSources(
  traitRows: readonly Record<string, unknown>[],
  targetCampaignId: string | null,
  sourceRows: readonly Record<string, unknown>[] = [],
): Promise<LibrarySourceNotice | null> {
  // "All campaigns" has no enabled-source list to consult, so there is nothing
  // here that could be true — say nothing rather than guessing.
  if (targetCampaignId === null) return null;

  const wanted = libraryReferencedIds(traitRows, sourceRows);
  const spells = wanted.library_spells ? await fetchRows("library_spells", wanted.library_spells, "id, name, source, source_title") : [];
  const tables = wanted.library_roll_tables ? await fetchRows("library_roll_tables", wanted.library_roll_tables, "id, name, source") : [];
  if (!spells.length && !tables.length) return null;

  // A roll table carries no book title of its own.
  let titles = new Map<string, string>();
  if (tables.length) {
    const books = await supabase.from("content_sources").select("key, title").in("key", tables.map((r) => r.source as string));
    if (books.error) throw books.error;
    titles = new Map((books.data ?? []).map((r) => [r.key, r.title]));
  }
  const libraryRows = [...spells, ...tables];

  const { data, error } = await supabase
    .from("campaign_enabled_sources")
    .select("source_slug")
    .eq("campaign_id", targetCampaignId);
  if (error) throw error;
  const enabled = new Set((data ?? []).map((r) => r.source_slug as string));

  const names: string[] = [];
  const sources = new Set<string>();
  for (const r of libraryRows) {
    const source = r.source as string | null;
    if (source === null || enabled.has(source)) continue;
    names.push(r.name as string);
    sources.add((r.source_title as string | undefined) ?? titles.get(source) ?? source);
  }
  return names.length ? { names, sources: [...sources] } : null;
}

/** The embedding kind for each copied table that has an embedding corpus
 *  (monsters embed through `embed-monsters`, which `queueEmbeddings` routes). */
const EMBED_ENTITY_FOR_TABLE: Partial<Record<BulkScopeTable, EmbedManyEntity>> = {
  items: "item",
  npcs: "npc",
  factions: "faction",
  monsters: "monster",
};

async function removeFeatureRows(ids: readonly string[]) {
  if (ids.length) await supabase.from("class_features").delete().in("id", ids);
}

async function copyToCampaign(input: CopyToCampaignInput): Promise<CopyToCampaignResult> {
  const { table, payloads, linkPayloads, dropped, needsSources } = input;

  // A species' own trait rows go in first: the species' `features` map names them, so they must exist before it does.
  // Rows nothing lists would be orphans, so a failed species insert takes them away again.
  const featureIds: string[] = [];
  for (const chunk of chunkArray(input.featurePayloads ?? [], CHUNK_SIZE)) {
    const { data, error } = await fromDynamicTable("class_features").insert(chunk).select("id");
    if (error) {
      await removeFeatureRows(featureIds);
      throw error;
    }
    featureIds.push(...(data ?? []).map((r) => r.id as string));
  }

  const insertedIds: string[] = [];
  // One background chain for the whole copy, so the in-flight bound holds
  // across chunks too (one many-mode request at a time). Never awaited by the copy itself: the rows exist once
  // the inserts commit, and making the DM wait on ~20 sequential embed groups
  // would turn a two-second copy into a minute for no feedback they can use.
  let embedding: Promise<void> = Promise.resolve();
  for (const chunk of chunkArray(payloads, CHUNK_SIZE)) {
    if (!chunk.length) continue;
    // A quota_exceeded error from the enforce_quota trigger (monsters,
    // puzzle_rooms, npcs, factions) rejects here uncaught — the caller turns
    // it into the paywall, this mutation does not own that decision.
    const { data, error } = await fromDynamicTable(table).insert(chunk).select("id");
    if (error) {
      if (!insertedIds.length) await removeFeatureRows(featureIds);
      throw error;
    }
    const chunkIds = (data ?? []).map((r) => r.id as string);
    insertedIds.push(...chunkIds);

    // Bulk insert bypasses the owning composable's create-mutation hook, so
    // the new rows need an embed call — otherwise they stay unretrievable
    // until the next admin backfill (mirrors useNpcs.ts and
    // useLocations.ts). One batched request per 100 rows (#972). Queued right after THIS chunk's insert succeeds,
    // not after the whole loop, so a later chunk's failure cannot leave an
    // earlier chunk's rows unembedded. Five of the ten bulk-scope tables have
    // an embedding corpus.
    const entity = EMBED_ENTITY_FOR_TABLE[table];
    if (entity) {
      embedding = embedding.then(async () => {
        await queueEmbeddings(entity, chunkIds);
      });
    }
  }
  void embedding;

  // Join rows name an entity's *minted* id (buildCopySetPlan mints every
  // copy's id before planning any payload — see copyToCampaign.ts), so they
  // must not be inserted until every entity row above has actually committed.
  // A throw anywhere in the loop above exits before this point is ever
  // reached, which is exactly right: a join row must never be written
  // pointing at an entity insert that didn't happen. `linkPayloads` is `{}`
  // for the eight tables that never produce one, so this is a no-op for them.
  let linked = 0;
  for (const [joinTable, rows] of Object.entries(linkPayloads) as [CopyJoinTable, Record<string, unknown>[]][]) {
    if (!rows.length) continue;
    for (const chunk of chunkArray(rows, CHUNK_SIZE)) {
      if (!chunk.length) continue;
      const { data, error } = await fromDynamicTable(joinTable).insert(chunk).select("id");
      if (error) throw error;
      linked += (data ?? []).length;
    }
  }

  return { copied: insertedIds.length, linked, dropped, needsSources };
}

/** Each join table's own list-query key(s) to invalidate when a batch copy
 *  inserted at least one row into it — mirrors `BULK_SCOPE_QUERY_KEY` above,
 *  but a join table can be read from either endpoint (a faction's own member
 *  list AND an NPC's own faction list), so some entries carry two keys.
 *  Sourced from useNpcInventory.ts, useFactions.ts and the connections registry —
 *  copied rather than imported for the same reason `BULK_SCOPE_QUERY_KEY`'s
 *  own docstring gives: importing the owning composables here would pull
 *  faction and NPC detail machinery into every page that can bulk-copy
 *  anything. Deliberately broad (the table-level key, not a specific
 *  npc/faction id): a batch's new ids are scattered across however many
 *  entities it copied, and invalidating the collection is the same trade the
 *  eight-table `BULK_SCOPE_QUERY_KEY` invalidation already makes. */
const JOIN_TABLE_QUERY_KEYS: Record<CopyJoinTable, string[]> = {
  world_links: [CONNECTIONS_KEY],
  kin_links: ["kin_links"],
  npc_inventory: ["npc-inventory"],
  faction_npcs: ["faction-npcs", "npc-factions"],
};

export function useCopyToCampaign() {
  const queryClient = useQueryClient();
  const invalidateQuota = useInvalidateQuota();

  return useMutation({
    mutationFn: copyToCampaign,
    onSuccess: (_data, { table, linkPayloads }) => {
      queryClient.invalidateQueries({ queryKey: [BULK_SCOPE_QUERY_KEY[table]] });
      // Four of the ten tables carry an enforce_quota trigger.
      if (table === "monsters" || table === "puzzle_rooms" || table === "npcs" || table === "factions") {
        invalidateQuota(table);
      }
      for (const [joinTable, rows] of Object.entries(linkPayloads) as [CopyJoinTable, Record<string, unknown>[]][]) {
        if (!rows.length) continue;
        for (const key of JOIN_TABLE_QUERY_KEYS[joinTable]) queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}
