#!/usr/bin/env tsx
/**
 * Seeds the shared library_backgrounds table from Open5e v2 backgrounds.
 *
 * Reuses src/lib/library/open5eBackgroundImport.ts's fetchBackgrounds() — the single
 * source of truth for the Open5e v2 → background mapping — and adds only CLI
 * plumbing, the library row shape, and the Supabase upsert. Mirrors
 * seed-library-species.ts.
 *
 * `source` and `source_document_key` are Open5e's document key, which is also
 * the `content_sources` key a campaign enables. `source_record_key` is Open5e's
 * record key; a new row's id is stableSrdId(source_record_key) and an existing
 * row keeps the id it has (carryExistingIds).
 *
 * Art is never written here: image_url and focal_point are left out of the upsert
 * payload, so a re-run does not take back a picture an admin has set.
 *
 * Run (default: every Open5e document that clears the redistribution guard and is
 * 5e-2014 or 5e-2024; A5E is not touched):
 *   npx tsx --tsconfig tsconfig.node.json --env-file=.env.local scripts/seed-library-backgrounds.ts
 *   npm run seed-library-backgrounds
 *
 * Optional flags:
 *   --list             List available Open5e v2 documents and exit
 *   --dry-run          Fetch + map only; print row counts per edition and book; write nothing
 *   <key> [<key>…]     Seed only the listed document keys (Open5e document keys, e.g. srd-2014 tdcs)
 *
 * Required env vars in .env.local (not required for --list or --dry-run):
 *   VITE_SUPABASE_URL         — project URL
 *   SUPABASE_SERVICE_ROLE_KEY — service-role key (bypasses RLS)
 */

import { BACKGROUND_GRANTS } from "@/data/backgroundGrants";
import { fetchBackgrounds, resolveOriginFeatAtImport, type ImportedBackground } from "@/lib/library/open5eBackgroundImport";
import { fetchOpen5eDocuments } from "@/lib/library/open5eMonsterImport";
import {
  fetchOpen5eDocumentRefs,
  isRedistributable,
  rulesetForDocument,
  stableSrdId,
} from "@/lib/library/open5eApi";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { BackgroundOriginFeat } from "@/types/background.types";
import type { ClassFeature } from "@/types/feature.types";
import type { SpeciesFeatureMap } from "@/types/species.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { featureMapOf } from "@/rules/speciesTraits";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  requireEnv,
  installOpen5eUserAgent,
  createServiceClient,
  upsertBatch,
  fetchStoredIdentities,
  carryExistingIds,
  parseSeedCliArgs,
  printAvailableDocuments,
  countByRuleset,
  assertRedistributableDocuments,
} from "./lib/seed-helpers";
import { pathToFileURL } from "node:url";

// ── row shape ─────────────────────────────────────────────────────────────────

/**
 * A `library_backgrounds` row as seeded: the mapped background minus everything
 * that is the per-user table's (owner, import flag, AI provenance) and minus the
 * art, which the seed never touches. `ruleset` is narrowed to non-null: the
 * column is NOT NULL with a ('2014'|'2024') check.
 */
export type SeededBackground = Omit<
  ImportedBackground,
  "ruleset" | "open5e_import" | "ai_provenance" | "image_url" | "focal_point" | "origin_feat" | "origin_feat_unresolved"
> & {
  /** The feat row the book names, resolved at import (`resolveOriginFeatAtImport`); null, with the name below, when none matches. */
  origin_feat: BackgroundOriginFeat | null;
  origin_feat_unresolved: string | null;
  id: string;
  ruleset: RulesetKey;
  source: string;
  source_title: string;
  source_document_key: string;
  source_record_key: string;
};

/**
 * Maps one mapped Open5e background into a `library_backgrounds` row, or `null`
 * when its document is neither 5e-2014 nor 5e-2024 (no ruleset to file it under; A5E is frozen). The origin feat is
 * resolved here, against the official feats: the library row stores the feat row's id, never the name.
 */
export function buildSeededBackgroundRow(row: ImportedBackground, feats: readonly ClassFeature[]): SeededBackground | null {
  const ruleset = row.ruleset;
  if (!ruleset || !row.source_document_key || !row.source_record_key) return null;
  const { equipment_grants: _grants, open5e_import: _import, ai_provenance: _ai, image_url: _image, focal_point: _focal, ...fields } = row;
  const book = row.source_document_key;
  return {
    ...fields,
    ...resolveOriginFeatAtImport(row, feats),
    id: stableSrdId(row.source_record_key),
    ruleset,
    source: book,
    source_title: row.source_title ?? book,
    source_document_key: book,
    source_record_key: row.source_record_key,
  };
}

// ── feature rows ──────────────────────────────────────────────────────────────

type LibraryRow = Omit<SeededBackground, "feature"> & { features: SpeciesFeatureMap };

/**
 * PostgREST sends the union of columns in a batch. Keep inserts separate so a refresh
 * cannot replace a curator's loadout with null, even when adding a new book alongside it.
 * The upstream equipment text is for display, never parsed as an inventory grant.
 */
export function backgroundSeedBatches(rows: readonly SeededBackground[], storedIds: ReadonlySet<string>) {
  const fresh: SeededBackground[] = [];
  const refresh: SeededBackground[] = [];
  for (const row of rows) {
    if (storedIds.has(row.id)) refresh.push(row);
    else fresh.push({ ...row, equipment_grants: BACKGROUND_GRANTS[row.id] ?? null });
  }
  return { fresh, refresh };
}

/** The record key of a library background's feature row: its own record key and `_feature` (the migration named it so). */
export const featureRecordKey = (backgroundRecordKey: string) => `${backgroundRecordKey}_feature`;

/**
 * Writes a background's feature as an official `class_features` row (kind background_feature, no owner, identified by
 * `featureRecordKey`) and returns the background as `library_backgrounds` stores it: the row listed in `features`. A row
 * that exists has its words, book and licence refreshed and its `mechanics` left alone: what a feature does is set on
 * the row (by the migration that made it, by #1305's audit), and a re-seed rebuilds the words only. A row the
 * background had and no longer has a feature for is not deleted here: its id goes into `stale`, for
 * `deleteStaleFeatureRows` to remove once the background row has stopped listing it (a failed upsert in between must not
 * leave the library row pointing at a deleted feature).
 */
export async function saveFeatureRow(supabase: SupabaseClient, row: SeededBackground, stale: string[] = []): Promise<LibraryRow> {
  const { feature, ...columns } = row;
  const key = featureRecordKey(row.source_record_key);
  const identity = { source_document_key: row.source_document_key, ruleset: row.ruleset };
  const { data: stored, error: storedError } = await supabase
    .from("class_features")
    .select("id")
    .is("user_id", null)
    .eq("kind", "background_feature")
    .eq("source_document_key", identity.source_document_key)
    .eq("ruleset", identity.ruleset)
    .eq("source_record_key", key);
  if (storedError) throw storedError;
  const existing = stored?.[0]?.id as string | undefined;

  if (!feature) {
    if (existing) stale.push(existing);
    return { ...columns, features: featureMapOf([]) };
  }
  const words = {
    name: feature.name,
    description: feature.description,
    source: row.source,
    source_revision: row.source_revision,
    source_license: row.source_license,
  };
  if (existing) {
    const { error } = await supabase.from("class_features").update(words).eq("id", existing);
    if (error) throw error;
    return { ...columns, features: featureMapOf([existing]) };
  }
  const { data, error } = await supabase
    .from("class_features")
    .insert({ ...words, user_id: null, kind: "background_feature", ...identity, source_record_key: key, mechanics: feature.mechanics })
    .select("id")
    .single();
  if (error) throw error;
  return { ...columns, features: featureMapOf([data.id as string]) };
}

/** Deletes the feature rows `saveFeatureRow` left for after the background rows were written. */
export async function deleteStaleFeatureRows(supabase: SupabaseClient, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from("class_features").delete().in("id", ids as string[]);
  if (error) throw error;
}

/** Every official feat, the rows an imported background's origin feat is resolved against. */
async function fetchOfficialFeats(supabase: SupabaseClient): Promise<ClassFeature[]> {
  const { data, error } = await supabase.from("class_features").select("*").is("user_id", null).eq("kind", "feat");
  if (error) throw error;
  return (data ?? []) as ClassFeature[];
}

/** Whether a document is one the library can hold backgrounds from: redistributable, and a 5e edition. */
export function isSeedableDocument(document: Open5eDocumentRef): boolean {
  return rulesetForDocument(document) !== null && isRedistributable(document);
}

// ── dry run ───────────────────────────────────────────────────────────────────

function printDryRunSummary(rows: SeededBackground[]): void {
  console.log("=== Dry run, no data written ===\n");
  console.log(`Total mapped: ${rows.length}`);
  for (const [ruleset, count] of Object.entries(countByRuleset(rows))) {
    console.log(`  ruleset ${ruleset}: ${count}`);
  }
  const perBook = new Map<string, number>();
  for (const row of rows) perBook.set(row.source, (perBook.get(row.source) ?? 0) + 1);
  console.log("\nPer book:");
  for (const [book, count] of [...perBook].sort()) console.log(`  ${book.padEnd(24)} ${count}`);
  console.log("\nSample rows:");
  for (const row of rows.slice(0, 2)) {
    console.log(JSON.stringify({
      id: row.id,
      name: row.name,
      ruleset: row.ruleset,
      conceptual_key: row.conceptual_key,
      source: row.source,
      source_document_key: row.source_document_key,
      source_record_key: row.source_record_key,
      asi_ability_trio: row.asi_ability_trio,
    }, null, 2));
  }
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  installOpen5eUserAgent();
  const parsed = parseSeedCliArgs(process.argv.slice(2));

  if (parsed.list) {
    console.log("Fetching available Open5e v2 documents…");
    printAvailableDocuments(await fetchOpen5eDocuments());
    return;
  }

  console.log("Checking documents are licensed for hosted redistribution…");
  const documents = await fetchOpen5eDocumentRefs();
  const documentKeys = parsed.documentKeys.length
    ? parsed.documentKeys
    : documents.filter(isSeedableDocument).map((document) => document.key);
  assertRedistributableDocuments(documentKeys, documents);
  console.log(`=== Seeding library_backgrounds (sources: ${documentKeys.join(", ")}) ===\n`);

  console.log("Step 1: Fetching + mapping backgrounds from Open5e v2…");
  const fetched = await fetchBackgrounds(documentKeys);
  const supabase = parsed.dryRun ? null : createServiceClient(requireEnv());
  // A dry run reads no database, so it resolves no origin feat: every one reads as unresolved in its summary.
  const feats = supabase ? await fetchOfficialFeats(supabase) : [];
  const mapped = fetched.map((row) => buildSeededBackgroundRow(row, feats));
  const minted = mapped.filter((row): row is SeededBackground => row !== null);
  if (minted.length < mapped.length) {
    console.log(`  Skipped ${mapped.length - minted.length} background(s) from a document with no supported ruleset.`);
  }
  console.log(`  Mapped ${minted.length} backgrounds.\n`);

  if (parsed.dryRun || !supabase) {
    printDryRunSummary(minted);
    return;
  }

  const unresolved = minted.filter((row) => row.origin_feat_unresolved !== null);
  for (const row of unresolved) console.log(`  ${row.name} (${row.ruleset}): no feat matches "${row.origin_feat_unresolved}"; its origin feat is left empty.`);
  const stored = await fetchStoredIdentities(supabase, "library_backgrounds");
  const withIds = carryExistingIds(minted, stored);
  console.log("Step 2: Upserting to library_backgrounds table…");
  const { fresh, refresh } = backgroundSeedBatches(withIds, new Set(stored.map((row) => row.id)));
  const stale: string[] = [];
  const conflict = "source_document_key,source_record_key";
  const writeBatch = async (batch: SeededBackground[], insertOnly: boolean) => {
    if (!batch.length) return;
    const rows: LibraryRow[] = [];
    for (const row of batch) rows.push(await saveFeatureRow(supabase, row, stale));
    await upsertBatch(supabase, "library_backgrounds", rows, conflict, { insertOnly });
  };
  await writeBatch(fresh, true);
  if (!parsed.insertOnly) await writeBatch(refresh, false);
  await deleteStaleFeatureRows(supabase, stale);
  console.log(`  Done, ${fresh.length + (parsed.insertOnly ? 0 : refresh.length)} rows upserted.\n`);
  console.log("=== Seeding complete ===");
}

// Entry-point guard: the test imports the helpers above, and a plain `import` must
// not reach the network.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
