#!/usr/bin/env tsx
/**
 * Seeds the shared library_species table from Open5e v2 — dual-edition by
 * default (SRD 5.1 "srd-2014" + SRD 5.2 "srd-2024"). One row per core species;
 * Open5e's subspecies records (High Elf, Malkin catfolk) are folded into their
 * parent's `subraces` rather than becoming rows of their own.
 *
 * Reuses src/lib/library/open5eSpeciesImport.ts's fetchOpen5eSpecies(), buildImportedFields()
 * and buildCreateOnlyDefaults() — the single source of truth for the Open5e v2
 * → row mapping (shared with the in-app SpeciesOpen5ePanel.vue import flow).
 * This script only adds CLI plumbing, the subspecies fold (groupSubspecies), the
 * library_species.id derivation (stableSrdId), the shared-table source/source_title
 * override (the Open5e document slug rather than its display name — needed for
 * campaign_enabled_sources gating, unlike the panel's per-user import which
 * keeps the display name), and the Supabase upsert. There is no art backfill
 * step — species have no canonical art source yet (unlike library_spells and
 * library_items, which fill a row with no picture from a same-named row).
 *
 * Run (seeds both 2014 + 2024 by default):
 *   npx tsx --tsconfig tsconfig.node.json --env-file=.env.local scripts/seed-library-species.ts
 *   npm run seed-library-species
 *
 * Optional flags:
 *   --all              Seed from every supported 5e-gamesystem document (2014, 2024, and any future ones)
 *   --list             List available Open5e v2 documents and exit
 *   --dry-run          Fetch + map only; print row counts per edition + 2 sample rows; write nothing
 *   <key> [<key>…]     Seed only the listed Open5e v2 document keys (default: srd-2014 srd-2024)
 *
 * Required env vars in .env.local (not required for --list or --dry-run):
 *   VITE_SUPABASE_URL         — project URL
 *   SUPABASE_SERVICE_ROLE_KEY — service-role key (bypasses RLS)
 */

import {
  fetchOpen5eSpecies,
  buildImportedFields,
  buildCreateOnlyDefaults,
  groupSubspecies,
} from "@/lib/library/open5eSpeciesImport";
import { withWalkSpeed } from "@/rules/speciesStats";
// Generic Open5e v2 document lister — not species-specific, so reused as-is
// rather than duplicated (only read/imported here, this file does not modify
// src/lib/library/open5eMonsterImport.ts).
import { fetchOpen5eDocuments } from "@/lib/library/open5eMonsterImport";
import { fetchOpen5eDocumentRefs, fetchSupported5eDocumentKeys, stableSrdId } from "@/lib/library/open5eApi";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { RulesetKey } from "@/types/ruleset.types";
import type { SpeciesFeatureMap, SpeciesSubraceDraft, SpeciesTraitDraft } from "@/types/species.types";
import { libraryTraitKeys } from "@/lib/library/speciesTraitKeys";
import { refreshedFeatureMap, speciesTraitIds } from "@/rules/speciesTraits";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  requireEnv,
  installOpen5eUserAgent,
  createServiceClient,
  upsertBatch,
  parseSeedCliArgs,
  printAvailableDocuments,
  countByRuleset,
  assertRedistributableDocuments,
  DEFAULT_SRD_DOCUMENT_KEYS,
  fetchStoredIdentities,
  carryExistingIds,
} from "./lib/seed-helpers";
import { pathToFileURL } from "node:url";

// ── row shape ─────────────────────────────────────────────────────────────────

type ImportedFields = ReturnType<typeof buildImportedFields>;
type CreateOnlyDefaults = ReturnType<typeof buildCreateOnlyDefaults>;

/**
 * `library_species` row: `buildImportedFields` + `buildCreateOnlyDefaults`, plus the shared-table id and the source/source_title
 * override described above. `ruleset` is narrowed to non-null: like
 * `library_monsters`, `library_species.ruleset` is `NOT NULL` with a
 * `('2014'|'2024')` check, so any row from a non-5e-2014/2024 document (e.g.
 * a5e) is filtered out — loudly — before upsert rather than silently coerced.
 */
type SeededSpecies = Omit<ImportedFields, "ruleset" | "source"> &
  Omit<CreateOnlyDefaults, "subraces"> & {
    id: string;
    ruleset: RulesetKey;
    source: string;
    source_title: string;
    /** The traits as drafts: `saveTraitRows` writes each as a feature row and turns them into the table's `features` maps. */
    subraces: SpeciesSubraceDraft[] | null;
  };

/**
 * Maps one core Open5e race into a `library_species` row, or `null` if
 * its document doesn't resolve to a supported ruleset (see `SeededSpecies`'s
 * doc comment above). `subraces` are its folded subspecies: Open5e content,
 * so a re-seed refreshes them like any other imported field.
 */
export function buildSeededSpeciesRow(
  race: Parameters<typeof buildImportedFields>[0],
  documentMetadata?: ReadonlyMap<string, Open5eDocumentRef>,
  subraces: readonly SpeciesSubraceDraft[] = [],
): SeededSpecies | null {
  // A species with no walking speed anywhere (no subrace states one either) takes 30, as the table's check requires.
  const imported = withWalkSpeed(buildImportedFields(race, documentMetadata), subraces);
  if (!imported.ruleset) return null;
  const createOnlyDefaults = buildCreateOnlyDefaults();
  return {
    ...imported,
    ...createOnlyDefaults,
    ruleset: imported.ruleset,
    subraces: subraces.length > 0 ? [...subraces] : null,
    id: stableSrdId(race.key),
    source: race.document.key,
    source_title: race.document.display_name ?? race.document.name,
  };
}

/** Columns a re-seed must leave alone on an existing row: art, focal point, heights, spells (`buildCreateOnlyDefaults`). `subraces` is Open5e content and refreshes. */
const CREATE_ONLY_COLUMNS = Object.keys(buildCreateOnlyDefaults()).filter((column) => column !== "subraces");

/**
 * Splits mapped rows into new ones, written whole, and existing ones, written
 * without the create-only columns. Upserting the whole row onto an existing
 * species reset its art, focal point and heights to null on every re-seed.
 * An existing row whose upstream record is empty (`emptyRecordKeys`, e.g.
 * `toh_shade`, whose Open5e traits array is a hole) is skipped, so a
 * hand-filled row is not wiped back to nothing; a fresh insert still goes through.
 */
export function splitForReseed(
  rows: readonly SeededSpecies[],
  existing: ReadonlyArray<{ source_document_key?: string | null; source_record_key?: string | null }>,
  emptyRecordKeys: ReadonlySet<string> = new Set(),
): { fresh: SeededSpecies[]; refresh: Partial<SeededSpecies>[]; keptEmpty: string[] } {
  const seeded = new Set(existing.map((row) => `${row.source_document_key}/${row.source_record_key}`));
  const fresh: SeededSpecies[] = [];
  const refresh: Partial<SeededSpecies>[] = [];
  const keptEmpty: string[] = [];
  for (const row of rows) {
    if (!seeded.has(`${row.source_document_key}/${row.source_record_key}`)) {
      fresh.push(row);
      continue;
    }
    if (row.source_record_key && emptyRecordKeys.has(row.source_record_key)) {
      keptEmpty.push(row.source_record_key);
      continue;
    }
    refresh.push(Object.fromEntries(Object.entries(row).filter(([column]) => !CREATE_ONLY_COLUMNS.includes(column))));
  }
  return { fresh, refresh, keptEmpty };
}

// ── trait rows ────────────────────────────────────────────────────────────────

type LibraryRow = Omit<SeededSpecies, "traits" | "subraces"> & {
  features: SpeciesFeatureMap;
  subraces: Array<Omit<SpeciesSubraceDraft, "traits"> & { features: SpeciesFeatureMap }> | null;
};

/**
 * Writes a species' traits as official `class_features` rows (kind species_trait, no owner, identified by
 * `libraryTraitKeys`) and returns the species as `library_species` stores it: the rows listed in `features`, none of
 * the draft traits. A row that exists has its words, book and licence refreshed and its `mechanics` left alone: what a
 * trait does is set on the row (by the migration that made it, by #1305's audit), and a re-seed rebuilds the words only.
 * A row the species listed before and no longer lists is deleted.
 */
export async function saveTraitRows(supabase: SupabaseClient, row: SeededSpecies): Promise<LibraryRow> {
  const { traits, subraces, ...columns } = row;
  const keys = libraryTraitKeys(
    row.source_record_key,
    traits.map((t) => t.name),
    (subraces ?? []).map((sub) => ({ name: sub.name, traitNames: sub.traits.map((t) => t.name) })),
  );
  const identity = { source_document_key: row.source_document_key, ruleset: row.ruleset };

  const { data: stored, error: storedError } = await supabase
    .from("class_features")
    .select("id, source_record_key")
    .is("user_id", null)
    .eq("kind", "species_trait")
    .eq("source_document_key", identity.source_document_key)
    .eq("ruleset", identity.ruleset)
    .like("source_record_key", `${row.source_record_key}\\_%`);
  if (storedError) throw storedError;
  const idByKey = new Map((stored ?? []).map((r) => [r.source_record_key as string, r.id as string]));

  async function write(draft: SpeciesTraitDraft, key: string): Promise<string> {
    const words = {
      name: draft.name,
      description: draft.description,
      source: row.source,
      source_revision: row.source_revision,
      source_license: row.source_license,
    };
    const existing = idByKey.get(key);
    if (existing) {
      const { error } = await supabase.from("class_features").update(words).eq("id", existing);
      if (error) throw error;
      return existing;
    }
    const { data, error } = await supabase
      .from("class_features")
      .insert({ ...words, user_id: null, kind: "species_trait", ...identity, source_record_key: key, mechanics: draft.mechanics })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  const ownIds: string[] = [];
  for (const [i, draft] of traits.entries()) ownIds.push(await write(draft, keys.own[i]!));
  const subraceIds: string[][] = [];
  for (const [j, sub] of (subraces ?? []).entries()) {
    const ids: string[] = [];
    for (const [i, draft] of sub.traits.entries()) ids.push(await write(draft, keys.subraces[j]![i]!));
    subraceIds.push(ids);
  }

  // Rows this species listed before and does not now (a trait the book dropped or renamed) go with the old list. What it
  // listed is read from its own stored row, never from a key prefix: "x_elf_" also begins another species' keys ("x_elf_high").
  const { data: before, error: beforeError } = await supabase
    .from("library_species")
    .select("features, subraces")
    .eq("source_document_key", identity.source_document_key)
    .eq("source_record_key", row.source_record_key)
    .eq("ruleset", identity.ruleset)
    .maybeSingle();
  if (beforeError) throw beforeError;
  const listedBefore = new Set(before ? speciesTraitIds(before) : []);
  const kept = new Set([...ownIds, ...subraceIds.flat()]);
  // A row with no key of the book's (the spells a species gives, made from its old list) is nobody's to rebuild.
  const bookRows = new Set([...idByKey.values(), ...kept]);
  const isBookRow = (id: string) => bookRows.has(id);
  const subraceBefore = new Map(((before?.subraces ?? []) as { name: string; features?: SpeciesFeatureMap }[]).map((sub) => [sub.name, sub.features]));
  const stale = [...idByKey.values()].filter((id) => listedBefore.has(id) && !kept.has(id));
  if (stale.length > 0) {
    const { error } = await supabase.from("class_features").delete().in("id", stale);
    if (error) throw error;
  }

  return {
    ...columns,
    features: refreshedFeatureMap(before?.features, ownIds, isBookRow),
    subraces: subraces
      ? subraces.map(({ traits: _drafts, ...sub }, j) => ({ ...sub, features: refreshedFeatureMap(subraceBefore.get(sub.name), subraceIds[j]!, isBookRow) }))
      : null,
  };
}

// ── dry run ───────────────────────────────────────────────────────────────────

function printDryRunSummary(rows: SeededSpecies[]): void {
  console.log("=== Dry run — no data written ===\n");
  console.log(`Total mapped: ${rows.length}`);
  const rulesetCounts = countByRuleset(rows);
  for (const [ruleset, count] of Object.entries(rulesetCounts)) {
    console.log(`  ruleset ${ruleset}: ${count}`);
  }
  console.log("\nSample rows:");
  for (const row of rows.slice(0, 2)) {
    console.log(JSON.stringify({
      id: row.id,
      name: row.name,
      ruleset: row.ruleset,
      conceptual_key: row.conceptual_key,
      source_document_key: row.source_document_key,
      source_record_key: row.source_record_key,
      source: row.source,
      source_title: row.source_title,
      size: row.size,
    }, null, 2));
  }
  console.log("\nSubraces:");
  for (const row of rows.filter((entry) => entry.subraces)) {
    console.log(`  ${row.id}: ${row.subraces?.map((subrace) => subrace.name).join(", ")}`);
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

  const documentKeys = parsed.all
    ? await fetchSupported5eDocumentKeys()
    : parsed.documentKeys.length
      ? parsed.documentKeys
      : [...DEFAULT_SRD_DOCUMENT_KEYS];

  console.log(`=== Seeding library_species (sources: ${documentKeys.join(", ")}) ===\n`);

  console.log("Checking requested document(s) are licensed for hosted redistribution…");
  // The embedded `document` ref on a /v2/species/ record never carries
  // `licenses` (verified against the live API) — only the full
  // /v2/documents/ listing does. Fetched once, reused both for the
  // redistribution guard and as the source_license lookup map below.
  const documents = await fetchOpen5eDocumentRefs();
  assertRedistributableDocuments(documentKeys, documents);
  const documentMetadata = new Map(documents.map((document) => [document.key, document]));

  console.log("Step 1: Fetching + mapping species from Open5e v2…");
  const races = await fetchOpen5eSpecies(documentKeys);
  const { core: coreRaces, subracesByParent, orphans } = groupSubspecies(races);
  console.log(`  Folded ${races.length - coreRaces.length - orphans.length} subspecies into their parent's subraces.`);
  if (orphans.length > 0) {
    // Not written anywhere: the shared table holds core species only, and an
    // orphan has no parent row to hang off. Named so a new document's odd
    // shape is noticed instead of silently dropped.
    console.log(`  Skipped ${orphans.length} subspecies whose parent is not in this run: ${orphans.map((race) => race.key).join(", ")}`);
  }

  const mapped = coreRaces.map((race) =>
    buildSeededSpeciesRow(race, documentMetadata, subracesByParent.get(race.key)),
  );
  const minted = mapped.filter((row): row is SeededSpecies => row !== null);
  const unsupported = mapped.length - minted.length;
  if (unsupported > 0) {
    console.log(`  Skipped ${unsupported} species from a non-5e-2014/2024 document (no supported ruleset).`);
  }
  console.log(`  Mapped ${minted.length} species.\n`);

  if (parsed.dryRun) {
    printDryRunSummary(minted);
    return;
  }

  const env = requireEnv();
  const supabase = createServiceClient(env);
  const existing = await fetchStoredIdentities(supabase, "library_species");
  const rows = carryExistingIds(minted, existing);

  console.log("Step 2: Upserting to library_species table…");
  const emptyRecordKeys = new Set(coreRaces.filter((race) => race.traits.length === 0).map((race) => race.key));
  const { fresh, refresh, keptEmpty } = splitForReseed(rows, existing, emptyRecordKeys);
  for (const key of keptEmpty) console.log(`  ${key}: Open5e's record is empty; keeping the stored row.`);
  const freshRows: LibraryRow[] = [];
  for (const row of fresh) freshRows.push(await saveTraitRows(supabase, row));
  await upsertBatch(supabase, "library_species", freshRows, "source_document_key,source_record_key");
  if (!parsed.insertOnly) {
    // A refreshed row is a partial (the create-only columns are left out), so its traits are saved from the full row.
    const refreshRows: object[] = [];
    for (const partial of refresh) {
      const full = rows.find((r) => r.source_document_key === partial.source_document_key && r.source_record_key === partial.source_record_key)!;
      const saved = await saveTraitRows(supabase, full);
      const { traits: _drafts, subraces: _subraceDrafts, ...rest } = partial;
      refreshRows.push({ ...rest, features: saved.features, subraces: saved.subraces });
    }
    await upsertBatch(supabase, "library_species", refreshRows, "source_document_key,source_record_key");
  }
  console.log(`  Done — ${fresh.length} inserted, ${parsed.insertOnly ? 0 : refresh.length} refreshed.\n`);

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
