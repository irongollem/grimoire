import { fetchAll, fetchAllFromDocuments, rulesetForDocument, slugifyKey } from "@/lib/library/open5eApi";
import type { Open5eDocumentRef } from "@/lib/library/open5eApi";
import type { AbilityScoreKey, BackgroundInsert, BackgroundOriginFeat } from "@/types/background.types";
import { ABILITY_SCORE_KEYS } from "@/types/background.types";
import { originFeatByName, parseOriginFeatText, type OriginFeatName } from "@/lib/library/originFeatByName";
import type { ClassFeature } from "@/types/feature.types";
import { canonicalToolName } from "@/rules/toolProficiency";

interface Open5eV2Document extends Open5eDocumentRef {
  publication_date?: string | null;
}

interface Open5eBenefit {
  name: string;
  desc: string;
  type: string;
}

interface Open5eV2Background {
  key: string;
  name: string;
  desc: string;
  benefits: Open5eBenefit[];
  document: Open5eDocumentRef;
}

const DOCUMENTS_URL = "https://api.open5e.com/v2/documents/";
const BACKGROUNDS_URL = "https://api.open5e.com/v2/backgrounds/";

function splitProficiencies(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-" || trimmed.toLowerCase() === "none") return [];
  if (/\b(either|your choice|from among|between|plus|choose)\b/i.test(trimmed)) {
    return [trimmed.replace(/\s*\.\s*$/, "")];
  }
  return trimmed.split(/[,;]|\band\b/i).map(value => value.trim()).filter(Boolean);
}

/**
 * This benefit text is prose, not data, and it is where the dirty values in
 * `party_members.tool_proficiencies` came from: four spellings of the
 * herbalism kit ("herbalism kit", "Herbalism kit", "Herbalist kit"), lowercase
 * "Alchemist's supplies", the fragment "or Disguise Kit." left by splitting on
 * commas, and "No additional tool proficiencies" — prose that names no tool at
 * all — all stored as if they were proficiencies.
 *
 * Canonicalising here stops new imports seeding that mess, and dropping the
 * `null`s keeps unusable literals out of the column entirely. Existing rows
 * are handled at read time by `hasToolProficiency`, so nothing needs a
 * backfill.
 */
function splitToolProficiencies(raw: string | null | undefined): string[] {
  return splitProficiencies(raw)
    .map((entry) => canonicalToolName(entry))
    .filter((entry): entry is string => entry !== null);
}

function benefit(background: Open5eV2Background, type: string): Open5eBenefit | undefined {
  return background.benefits?.find(entry => entry.type === type);
}

const ABILITY_SCORE_KEY_SET: ReadonlySet<string> = new Set(ABILITY_SCORE_KEYS);

/**
 * Open5e 2024 backgrounds ship their ASI trio as a comma-separated list of full
 * ability names in the `ability_score` benefit, e.g. "Intelligence, Wisdom, Charisma".
 * Returns null unless all three parse cleanly — a partial/malformed trio can't
 * drive the +2/+1 vs +1/+1/+1 picker, so we'd rather surface nothing than a lie.
 */
function parseAbilityTrio(desc: string | null | undefined): AbilityScoreKey[] | null {
  if (!desc) return null;
  const trio = desc
    .split(",")
    .map(part => part.trim().toLowerCase())
    .filter((part): part is AbilityScoreKey => ABILITY_SCORE_KEY_SET.has(part));
  return trio.length === 3 ? trio : null;
}

/**
 * A background as the book words it: the origin feat is still a name and a variant. What is stored is the feat row's id,
 * which only the caller that can read the feats can resolve (`resolveOriginFeatAtImport`, the seed script), so the
 * mapping stays pure.
 */
export type ImportedBackground = Omit<BackgroundInsert, "origin_feat"> & { origin_feat: OriginFeatName | null };

/** The book's feature as a feature row's words; a feature the book gives no name takes the generic one. */
function featureDraft(feature: Open5eBenefit | undefined): BackgroundInsert["feature"] {
  const name = feature?.name?.trim();
  const description = feature?.desc?.trim();
  if (!name && !description) return null;
  return { name: name || "Feature", description: description ?? "", mechanics: {} };
}

/**
 * The origin feat of an imported background as the reference a background stores, resolved once, here: the feat row
 * `originFeatByName` finds among `feats`. A feat no row matches is not stored as a name: the grant is left empty and the
 * name goes to `origin_feat_unresolved`, which the editor shows as "pick the feat again".
 */
export function resolveOriginFeatAtImport(
  row: ImportedBackground,
  feats: readonly ClassFeature[],
): { origin_feat: BackgroundOriginFeat | null; origin_feat_unresolved: string | null } {
  if (!row.origin_feat) return { origin_feat: null, origin_feat_unresolved: null };
  const resolved = originFeatByName(row.origin_feat, feats, row.ruleset ?? null);
  if (resolved) return { origin_feat: resolved, origin_feat_unresolved: null };
  const { name, variant } = row.origin_feat;
  return { origin_feat: null, origin_feat_unresolved: variant ? `${name} (${variant})` : name };
}

function mapBackground(
  background: Open5eV2Background,
  documents: Map<string, Open5eV2Document>,
): ImportedBackground {
  const documentMetadata = documents.get(background.document.key);
  const document: Open5eDocumentRef = documentMetadata ?? background.document;
  const feature = benefit(background, "feature")
    ?? benefit(background, "adventures_and_advancement")
    ?? background.benefits?.find(entry => ![
      "ability_score", "equipment", "feat", "language", "skill_proficiency",
      "tool_proficiency", "suggested_characteristics", "connection_and_memento",
    ].includes(entry.type));
  const feat = benefit(background, "feat");

  return {
    name: background.name,
    description: background.desc?.trim() || null,
    skill_proficiencies: splitProficiencies(benefit(background, "skill_proficiency")?.desc),
    tool_proficiencies: splitToolProficiencies(benefit(background, "tool_proficiency")?.desc),
    languages: splitProficiencies(benefit(background, "language")?.desc),
    equipment: benefit(background, "equipment")?.desc?.trim() || null,
    feature: featureDraft(feature),
    asi_ability_trio: parseAbilityTrio(benefit(background, "ability_score")?.desc),
    origin_feat: parseOriginFeatText(feat?.desc),
    suggested_characteristics: benefit(background, "suggested_characteristics")?.desc?.trim() || null,
    tags: [],
    source: document.key,
    source_title: document.display_name || document.name,
    source_url: document.permalink ?? null,
    open5e_import: true,
    image_url: null,
    focal_point: null,
    ruleset: rulesetForDocument(document),
    conceptual_key: slugifyKey(background.name),
    source_document_key: document.key,
    source_record_key: background.key,
    source_revision: documentMetadata?.publication_date ?? document.name,
    source_license: documentMetadata?.licenses?.map(license => license.key).join(", ") || null,
    provenance: {
      provider: "open5e-v2",
      document: {
        key: document.key,
        name: document.name,
        publisher: document.publisher ?? null,
        gamesystem: document.gamesystem ?? null,
        permalink: document.permalink ?? null,
      },
    },
  };
}

/**
 * Fetch V2 records without collapsing equal names from different documents.
 * Fetches `/v2/documents/` exactly once: previously this both called
 * `fetchSupported5eDocumentKeys()` (its own internal `/v2/documents/` fetch,
 * used only to derive the default document-key scope) and separately fetched
 * the full document rows again for the id → metadata map used by
 * `mapBackground`. Fetching once and deriving both from the same rows avoids
 * the duplicate round trip.
 */
export async function fetchBackgrounds(sourceKeys?: string[]): Promise<ImportedBackground[]> {
  const documentRows = await fetchAll<Open5eV2Document>(DOCUMENTS_URL);
  const documentKeys = sourceKeys?.length
    ? sourceKeys
    : documentRows.filter(document => rulesetForDocument(document) !== null).map(document => document.key);
  const raw = await fetchAllFromDocuments<Open5eV2Background>(BACKGROUNDS_URL, documentKeys);
  const documents = new Map(documentRows.map(document => [document.key, document]));
  return raw.map(background => mapBackground(background, documents));
}
