#!/usr/bin/env tsx
/**
 * Seeds the shared library_items table (issue #303) from two sources:
 *
 *   1. Open5e v2 weapons/armor/magicitems — dual-edition by default (SRD 5.1
 *      "srd-2014" + SRD 5.2 "srd-2024"), via src/lib/library/open5eImport.ts's
 *      fetchOpen5eItems(), the single source of truth for the Open5e v2 → row
 *      mapping (shared with the in-app admin import flow). These rows keep
 *      their mapped ruleset ('2014'/'2024').
 *   2. The grimoire-bundled mundane datasets (src/data/gear.ts,
 *      provisions.ts, services.ts, ammunition.ts) — ALWAYS included
 *      regardless of the requested document keys, since they're
 *      grimoire-owned, not Open5e-sourced. Unlike the per-user
 *      useImportOpen5eItems() import this seed replaces, these are stamped
 *      `ruleset: null` (edition-neutral) rather than "2014" — mundane gear
 *      must show up in both 2014 and 2024 campaigns, not just 2014 ones.
 *      The exception is an entry the SRD covers in one edition only, which
 *      names the other edition itself (see mapBundledRows).
 *
 * A picture is stored on the library_items row (#1292), so the upsert never sends one
 * (`withoutStoredPictures`): the importer's rows carry `image_url: null`, which would blank
 * every stored picture on a re-import. Afterwards a row with no picture takes the picture of
 * a same-named row (the other ruleset's copy).
 *
 * This script only adds CLI plumbing, the library_items.id derivation
 * (ItemInsert has no `id`), the bundled-dataset identity derivation, the
 * Supabase upsert, and the same-name art fill — it does not re-implement the
 * Open5e → row field mapping (that lives in src/lib/library/open5eImport.ts).
 *
 * Run (seeds both 2014 + 2024, plus the bundled datasets, by default):
 *   npx tsx --tsconfig tsconfig.node.json --env-file=.env.local scripts/seed-library-items.ts
 *   npm run seed-library-items
 *
 * Optional flags:
 *   --all              Seed Open5e items from every supported 5e-gamesystem document (2014, 2024, and any future ones)
 *   --list              List available Open5e v2 documents and exit
 *   --dry-run           Fetch + map only; print row counts per ruleset + 2 sample rows (one API, one bundled); write nothing
 *   --insert-only       Add rows that are new; leave existing rows (and their curation) untouched.
 *                       Use it to add a book: its magic weapons wrap SRD base weapons, so the SRD
 *                       documents must be in the same run, and a plain upsert would overwrite them.
 *   <key> [<key>…]      Seed Open5e items only from the listed document keys (default: srd-2014 srd-2024)
 *
 * The bundled datasets are seeded unconditionally regardless of which
 * document keys are requested — they aren't Open5e content.
 *
 * Required env vars in .env.local (not required for --list or --dry-run):
 *   VITE_SUPABASE_URL         — project URL
 *   SUPABASE_SERVICE_ROLE_KEY — service-role key (bypasses RLS)
 */

import { fetchOpen5eItems } from "@/lib/library/open5eImport";
import { ITEM_OWNED_FIELDS, mergeImportedItems, withoutFolded, type StoredItemRules } from "@/lib/library/importBaseline";
import { withSlotTags } from "@/lib/library/slotTags";
import { fetchAll, fetchOpen5eDocumentRefs, fetchSupported5eDocumentKeys, rulesetForDocument, slugifyKey, stableSrdId } from "@/lib/library/open5eApi";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { ItemInsert, StaticItemData } from "@/types/item.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  requireEnv,
  installOpen5eUserAgent,
  createServiceClient,
  fetchAllRows,
  fetchStoredIdentities,
  carryExistingIds,
  upsertBatch,
  parseSeedCliArgs,
  printAvailableDocuments,
  countByRuleset,
  assertRedistributableDocuments,
  DEFAULT_SRD_DOCUMENT_KEYS,
  type DocumentSummary,
} from "./lib/seed-helpers";
import { pathToFileURL } from "node:url";

/**
 * Unlike the monster/spell/background importers, src/lib/library/open5eImport.ts
 * (items) has no `fetchOpen5eDocuments()` of its own — each of those files
 * independently duplicates the same "list 5e-gamesystem documents" query.
 * Rather than adding a fourth copy there (out of scope for this script) or
 * importing a same-named helper from an unrelated importer module, this is
 * reimplemented locally from the shared open5eApi.ts primitives.
 */
async function fetchOpen5eDocumentSummaries(): Promise<DocumentSummary[]> {
  const docs = await fetchAll<Open5eDocumentRef>("https://api.open5e.com/v2/documents/");
  return docs
    .filter((document) => rulesetForDocument(document) !== null)
    .map((document) => ({ slug: document.key, title: document.display_name || document.name }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// ── row shape ─────────────────────────────────────────────────────────────────

/**
 * library_items row, seed-script side. `spell_ids` (not a library_items column — see
 * the migration), `campaign_id`, and `dm_notes` (per-user-only concerns, not
 * meaningful on a shared/admin-only table) are dropped from `ItemInsert`.
 * `ruleset` is narrowed to `RulesetKey | null` (never `undefined`): API rows
 * always carry one of the two supported rulesets (unsupported-gamesystem
 * rows are filtered out below), bundled rows are explicitly `null`.
 */
type SeededItem = Omit<ItemInsert, "spell_ids" | "campaign_id" | "dm_notes" | "ruleset"> & {
  id: string;
  ruleset: RulesetKey | null;
};

const BUNDLED_SOURCE_DOCUMENT_KEY = "grimoire-bundled";

/** Type guard: narrows an ItemInsert's optional `ruleset`/`source_record_key` to non-null. */
function isSupportedApiItem(item: ItemInsert): item is ItemInsert & { ruleset: RulesetKey; source_record_key: string } {
  return (item.ruleset === "2014" || item.ruleset === "2024") && item.source_record_key != null;
}

/**
 * Maps Open5e-sourced ItemInsert rows (already carrying full identity
 * metadata from open5eImport.ts's `metadata()`) to SeededItem rows. Drops
 * anything without a supported ruleset or a source_record_key (no stable id
 * derivable) — mirrors seed-library-monsters.ts's non-5e-document handling.
 */
function mapApiRows(items: readonly ItemInsert[]): { rows: SeededItem[]; skipped: number } {
  const supported = items.filter(isSupportedApiItem);
  const rows: SeededItem[] = supported.map((item) => {
    const { spell_ids: _spellIds, campaign_id: _campaignId, dm_notes: _dmNotes, ...rest } = item;
    return { ...rest, tags: withSlotTags(item.tags, item.name, item.item_type), id: stableSrdId(item.source_record_key) };
  });
  return { rows, skipped: items.length - supported.length };
}

/**
 * Maps the grimoire-bundled static datasets (GEAR/PROVISIONS/SERVICES/
 * AMMUNITION) to SeededItem rows. Identity fields are derived the same way
 * useImportOpen5eItems() (src/composables/useItems.ts) derives them for its
 * per-user import — conceptual_key = slugified name, source_document_key =
 * "grimoire-bundled", source_record_key = "grimoire-bundled:<slug>",
 * source_revision = "bundled", provenance = { provider: "grimoire" } — with
 * one deliberate difference: `ruleset` defaults to null. The old per-user
 * import stamped these "2014", which starved 2024 campaigns of mundane gear;
 * mundane gear is edition-neutral and belongs in both. An entry the SRD
 * covers in one edition only carries its own `ruleset`, the edition with no
 * SRD row (see WORKSHOP_LIBRARY_EQUIVALENTS), so neither edition lists it twice.
 *
 * `source`/`source_title` are left exactly as the data files define them
 * (mostly "srd", some `null` for grimoire-original crafting ingredients) —
 * not overridden.
 */
function mapBundledRows(items: readonly StaticItemData[]): SeededItem[] {
  return items.map((item) => {
    const slug = slugifyKey(item.name);
    const sourceRecordKey = `${BUNDLED_SOURCE_DOCUMENT_KEY}:${slug}`;
    const { spell_ids: _spellIds, campaign_id: _campaignId, dm_notes: _dmNotes, ...rest } = item;
    return {
      ...rest,
      tags: withSlotTags(item.tags, item.name, item.item_type),
      curse_description: null,
      is_arcane_focus: false,
      ruleset: item.ruleset ?? null,
      conceptual_key: slug,
      source_document_key: BUNDLED_SOURCE_DOCUMENT_KEY,
      source_record_key: sourceRecordKey,
      source_revision: "bundled",
      source_license: null,
      provenance: { provider: "grimoire" },
      id: stableSrdId(sourceRecordKey),
    };
  });
}

async function loadBundledDatasets(): Promise<SeededItem[]> {
  const [{ GEAR }, { PROVISIONS }, { SERVICES }, { AMMUNITION }] = await Promise.all([
    import("@/data/gear"),
    import("@/data/provisions"),
    import("@/data/services"),
    import("@/data/ammunition"),
  ]);
  return mapBundledRows([...GEAR, ...PROVISIONS, ...SERVICES, ...AMMUNITION]);
}

// ── pictures: kept on re-import, shared between same-named rows ─────────────────

/**
 * The rows without `image_url` and `image_focal_point`. Every row of one upsert batch must have the same
 * keys (a missing key is sent as null), so none sends them: a new row starts without a picture, and an existing row keeps
 * the one stored. Bug it prevents: the importer's `image_url: null` blanking every stored picture on a re-import.
 */
export function withoutStoredPictures<T extends object>(rows: readonly T[]): Omit<T, "image_url" | "image_focal_point">[] {
  return rows.map((row) => {
    const { image_url: _imageUrl, image_focal_point: _focal, ...rest } = row as T & { image_url?: unknown; image_focal_point?: unknown };
    return rest;
  });
}

export interface ItemArtRow {
  id: string;
  name: string;
  image_url: string | null;
  image_focal_point: { x: number; y: number } | null;
}

export interface ResolvedItemArt {
  id: string;
  image_url: string;
  image_focal_point: { x: number; y: number } | null;
}

/**
 * Groups library_items row ids by lowercased name. A name can match MULTIPLE library_items rows (the same
 * weapon/armor appears once per ruleset, 2014 + 2024), so every matching row gets the picture, not just the first.
 */
export function groupIdsByLowerName(rows: ReadonlyArray<{ id: string; name: string }>): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const { id, name } of rows) {
    const key = name.toLowerCase();
    const list = map.get(key);
    if (list) list.push(id);
    else map.set(key, [id]);
  }
  return map;
}

/**
 * A row with no picture takes the picture and focal point of a same-named row that has one (lowest id when several
 * do). A row that has a picture is never in the result, in either import mode.
 */
export function resolveItemArt(rows: readonly ItemArtRow[]): ResolvedItemArt[] {
  const donors = new Map<string, ItemArtRow & { image_url: string }>();
  for (const row of rows) {
    if (row.image_url === null) continue;
    const key = row.name.toLowerCase();
    const held = donors.get(key);
    if (!held || row.id < held.id) donors.set(key, { ...row, image_url: row.image_url });
  }
  const resolved: ResolvedItemArt[] = [];
  for (const [name, ids] of groupIdsByLowerName(rows.filter((row) => row.image_url === null))) {
    const donor = donors.get(name);
    if (!donor) continue;
    for (const id of ids) resolved.push({ id, image_url: donor.image_url, image_focal_point: donor.image_focal_point });
  }
  return resolved;
}

async function backfillArt(supabase: SupabaseClient): Promise<void> {
  const stored = await fetchAllRows<ItemArtRow>((from, to) =>
    supabase.from("library_items").select("id,name,image_url,image_focal_point").order("id").range(from, to).returns<ItemArtRow[]>(),
  );
  const resolved = resolveItemArt(stored);
  if (!resolved.length) {
    console.log("  No item lacks a picture a same-named item has: nothing to fill.");
    return;
  }
  console.log(`  Filling ${resolved.length} library_items from a same-named item…`);

  const PATCH_BATCH = 25;
  for (let i = 0; i < resolved.length; i += PATCH_BATCH) {
    await Promise.all(
      resolved.slice(i, i + PATCH_BATCH).map(async ({ id, image_url, image_focal_point }) => {
        // `is null` again in the write: a picture set since the read is never replaced.
        const { error } = await supabase.from("library_items").update({ image_url, image_focal_point }).eq("id", id).is("image_url", null);
        if (error) throw error;
      }),
    );
    process.stdout.write(`\r  Art patched ${Math.min(i + PATCH_BATCH, resolved.length)} / ${resolved.length}`);
  }
  console.log();
}

// ── dry run ───────────────────────────────────────────────────────────────────

/** Tallies rows per ruleset for the --dry-run summary, bucketing `null` under "neutral" (bundled gear). */
function countByRulesetOrNeutral(rows: ReadonlyArray<{ ruleset: RulesetKey | null }>): Record<string, number> {
  return countByRuleset(rows.map((row) => ({ ruleset: row.ruleset ?? "neutral" })));
}

function printDryRunSummary(rows: SeededItem[]): void {
  console.log("=== Dry run — no data written ===\n");
  console.log(`Total mapped: ${rows.length}`);
  const counts = countByRulesetOrNeutral(rows);
  for (const [ruleset, count] of Object.entries(counts)) {
    console.log(`  ruleset ${ruleset}: ${count}`);
  }

  const apiSample = rows.find((row) => row.source_document_key !== BUNDLED_SOURCE_DOCUMENT_KEY);
  const bundledSample = rows.find((row) => row.source_document_key === BUNDLED_SOURCE_DOCUMENT_KEY);

  console.log("\nSample rows:");
  for (const row of [apiSample, bundledSample]) {
    if (!row) continue;
    console.log(JSON.stringify({
      id: row.id,
      name: row.name,
      item_type: row.item_type,
      ruleset: row.ruleset,
      conceptual_key: row.conceptual_key,
      source_document_key: row.source_document_key,
      source_record_key: row.source_record_key,
    }, null, 2));
  }
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  installOpen5eUserAgent();
  const parsed = parseSeedCliArgs(process.argv.slice(2));

  if (parsed.list) {
    console.log("Fetching available Open5e v2 documents…");
    printAvailableDocuments(await fetchOpen5eDocumentSummaries());
    return;
  }

  const documentKeys = parsed.all
    ? await fetchSupported5eDocumentKeys()
    : parsed.documentKeys.length
      ? parsed.documentKeys
      : [...DEFAULT_SRD_DOCUMENT_KEYS];

  console.log(`=== Seeding library_items (Open5e sources: ${documentKeys.join(", ")}; plus grimoire-bundled) ===\n`);

  // Scoped to `documentKeys` (the Open5e sources) only — "grimoire-bundled" is
  // never an Open5e document and is never passed here; it's loaded separately
  // below via loadBundledDatasets(), unconditionally, with no upstream lookup.
  console.log("Checking requested document(s) are licensed for hosted redistribution…");
  assertRedistributableDocuments(documentKeys, await fetchOpen5eDocumentRefs());

  console.log("Step 1: Fetching + mapping items from Open5e v2…");
  const apiItems = await fetchOpen5eItems(documentKeys);
  const { rows: apiRows, skipped } = mapApiRows(apiItems);
  if (skipped > 0) {
    console.log(`  Skipped ${skipped} item(s) with no supported ruleset or no source_record_key.`);
  }
  console.log(`  Mapped ${apiRows.length} Open5e items.`);

  console.log("Step 2: Loading grimoire-bundled datasets (gear, provisions, services, ammunition)…");
  const bundledRows = await loadBundledDatasets();
  console.log(`  Mapped ${bundledRows.length} bundled items.\n`);

  const minted: SeededItem[] = [...apiRows, ...bundledRows];

  if (parsed.dryRun) {
    printDryRunSummary(minted);
    return;
  }

  const env = requireEnv();
  const supabase = createServiceClient(env);

  // A re-import must not undo what an admin or an enhancement pass wrote into the owned fields: each is refreshed
  // only while the stored row still holds what this import last wrote there (`provenance.imported`).
  const stored = await fetchAllRows<StoredItemRules>((from, to) =>
    supabase.from("library_items").select(`source_document_key,source_record_key,${ITEM_OWNED_FIELDS.join(",")},provenance`).order("id").range(from, to).returns<StoredItemRules[]>(),
  );
  const rows = carryExistingIds(withoutFolded(minted, stored), await fetchStoredIdentities(supabase, "library_items"));
  const protectedRows = mergeImportedItems(rows, stored);
  for (const { name, fields } of protectedRows.kept) console.log(`  Kept ${fields.join(" and ")} of ${name}: edited since the last import.`);

  console.log("Step 3: Upserting to library_items table…");
  await upsertBatch(supabase, "library_items", withoutStoredPictures(protectedRows.rows), "source_document_key,source_record_key", { insertOnly: parsed.insertOnly });
  console.log(`  Done — ${protectedRows.rows.length} rows upserted.\n`);

  console.log("Step 4: Filling pictures from same-named items…");
  await backfillArt(supabase);
  console.log("  Art backfill complete.\n");

  console.log("=== Seeding complete ===");
}

// Entry-point guard: these modules also export helpers their .test.ts files
// import directly. Without it, a plain `import` runs main() — which reaches the
// network before vitest can tear the worker down, producing "Failed to
// terminate forks worker" on every full-suite run. Only auto-run when this file
// is the actual entrypoint.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
