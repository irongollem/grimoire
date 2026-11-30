/**
 * 2024 PHB background mechanics: the ability-score-increase choice a player
 * makes from a background's fixed ability trio (+2/+1 split or +1/+1/+1), and
 * the background's Origin feat, found by the id the background holds (#911 wave 3b).
 *
 * Pure logic — no Vue, no Supabase — so it's usable from both the character
 * creation wizard (useCharacterCreationForm) and the standalone background
 * picker (PlayerBackgroundPickerView), and is unit-testable on its own.
 */
import type { SaveKey } from "@/types/party.types";
import type { Json } from "@/types/database.generated";
import type { AbilityScoreKey, BackgroundOriginFeat } from "@/types/background.types";
import type { ClassFeature } from "@/types/feature.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { ABILITY_KEYS } from "@/types/card.types";

export type BackgroundAsiMode = "plus2plus1" | "plus1plus1plus1";

export type BackgroundAsiChoice = {
  mode: BackgroundAsiMode;
  /** Ability receiving +2. Only meaningful (and required) in "plus2plus1" mode. */
  primary?: SaveKey;
  /** Ability receiving +1 alongside `primary`. Only meaningful (and required) in "plus2plus1" mode. */
  secondary?: SaveKey;
};

/** Maps a background's full ability names to the abbreviated SaveKeys stored on PartyMember. */
export const ABILITY_TO_SAVE_KEY: Record<AbilityScoreKey, SaveKey> = {
  strength: "str", dexterity: "dex", constitution: "con",
  intelligence: "int", wisdom: "wis", charisma: "cha",
};

// Same six keys, same order as the local literal this replaced — ABILITY_KEYS
// (src/types/card.types.ts) is the shared source of truth for the ability-key set.
const SAVE_KEYS: readonly SaveKey[] = ABILITY_KEYS;

function asSaveKey(value: unknown): SaveKey | undefined {
  return typeof value === "string" && (SAVE_KEYS as readonly string[]).includes(value)
    ? (value as SaveKey)
    : undefined;
}

/** Maps a background's ASI ability trio (full names) to the abbreviated SaveKeys used on PartyMember. */
export function trioToSaveKeys(trio: readonly AbilityScoreKey[] | null | undefined): SaveKey[] {
  return (trio ?? []).map(name => ABILITY_TO_SAVE_KEY[name]);
}

/**
 * True when `choice` is a complete, well-formed selection for the given trio:
 * every ability referenced belongs to the trio, and plus2plus1 names two
 * distinct abilities (the third is implicitly left untouched).
 */
export function isValidAsiChoice(
  choice: BackgroundAsiChoice | null | undefined,
  trio: readonly AbilityScoreKey[] | null | undefined,
): boolean {
  const allowed = new Set(trioToSaveKeys(trio));
  if (allowed.size !== 3 || !choice) return false;
  if (choice.mode === "plus1plus1plus1") return true;
  if (choice.mode === "plus2plus1") {
    return !!choice.primary && !!choice.secondary
      && choice.primary !== choice.secondary
      && allowed.has(choice.primary)
      && allowed.has(choice.secondary);
  }
  return false;
}

/** The ability-score deltas a valid choice grants. Empty for an invalid/incomplete choice. */
export function abilityBonusesForChoice(
  choice: BackgroundAsiChoice | null | undefined,
  trio: readonly AbilityScoreKey[] | null | undefined,
): Partial<Record<SaveKey, number>> {
  if (!isValidAsiChoice(choice, trio)) return {};
  if (choice!.mode === "plus1plus1plus1") {
    const bonuses: Partial<Record<SaveKey, number>> = {};
    for (const key of trioToSaveKeys(trio)) bonuses[key] = 1;
    return bonuses;
  }
  return { [choice!.primary!]: 2, [choice!.secondary!]: 1 };
}

/**
 * Runtime-validate a `class_choices.background_asi` value read back from the
 * DB (jsonb → unknown). Returns null for anything malformed rather than
 * trusting the shape blindly.
 */
export function parseBackgroundAsiChoice(raw: unknown): BackgroundAsiChoice | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.mode !== "plus2plus1" && obj.mode !== "plus1plus1plus1") return null;
  return { mode: obj.mode, primary: asSaveKey(obj.primary), secondary: asSaveKey(obj.secondary) };
}

export interface ResolvedOriginFeat {
  originFeat: BackgroundOriginFeat;
  /** The feat row the background points at, or null when no readable row has that id. */
  feature: ClassFeature | null;
}

/**
 * Finds a background's Origin feat among the readable feats by the id the background holds. Returns null only when the
 * background grants no feat at all; an id with no readable row (a feat deleted, or not among this table's books) still
 * returns a result with `feature: null` so callers can refuse to save a feat the sheet cannot show. Nothing here reads
 * a name: the migration (and the importer, at import) resolved the name to an id once.
 */
export function resolveOriginFeat(
  originFeat: BackgroundOriginFeat | null | undefined,
  features: readonly ClassFeature[],
): ResolvedOriginFeat | null {
  if (!originFeat) return null;
  const feature = features.find((f) => f.id === originFeat.feature_id && f.kind === "feat") ?? null;
  return { originFeat, feature };
}

/**
 * Whether a feat can be a background's origin feat: an origin-category feat, or one with no category (homebrew). The
 * same rule the migration resolved the old names by, so a feat it linked can be picked again.
 */
function isOriginCategory(f: ClassFeature): boolean {
  return !f.feat_category || f.feat_category === "origin";
}

/**
 * The feats a background's editor offers as its origin feat: the origin-category feats of the background's edition (a
 * row of no edition is both's), by name. A General feat, a feature and a feat of the other edition are never offered:
 * a 2014 "Alert" shares a name with the 2024 origin feat but is a different rule.
 */
export function originFeatOptions(features: readonly ClassFeature[], ruleset: RulesetKey | null): ClassFeature[] {
  return features
    .filter((f) => f.kind === "feat" && isOriginCategory(f) && (ruleset === null || !f.ruleset || f.ruleset === ruleset))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The `class_choices` keys that record a background's origin feat. */
export const ORIGIN_FEAT_KEYS = ["origin_feat_id", "origin_feat_variant"] as const;

/**
 * `class_choices` after the origin feat changes: the previous one comes out of
 * `feats` (its first occurrence, which is the origin by the sheet's own rule),
 * and the new one goes in with its variant. Pass null to only take the old one
 * back. The background step and the player-side re-pick both write through
 * here so the two stay one rule.
 */
export function withOriginFeat(
  classChoices: Record<string, Json | undefined>,
  next: { featId: string; variant: string | null } | null,
): Record<string, Json | undefined> {
  const out: Record<string, Json | undefined> = { ...classChoices };
  const feats = Array.isArray(out.feats) ? out.feats.filter((v): v is string => typeof v === "string") : [];
  const previous = typeof out.origin_feat_id === "string" ? out.origin_feat_id : null;
  if (previous !== null) {
    const at = feats.indexOf(previous);
    if (at >= 0) feats.splice(at, 1);
  }
  for (const key of ORIGIN_FEAT_KEYS) delete out[key];
  if (next) {
    // The origin is the first occurrence of its id, so it goes in front.
    feats.unshift(next.featId);
    out.origin_feat_id = next.featId;
    if (next.variant) out.origin_feat_variant = next.variant;
  }
  if (feats.length > 0) out.feats = feats;
  else delete out.feats;
  return out;
}

/** The sentence shown when a background's origin feat is not among this table's books. */
export function unresolvedOriginFeatMessage(): string {
  return "This background's origin feat is not in this table's books.";
}

/**
 * Why a 2024 background cannot be taken yet, or null: its grant was cleared and names a feat to pick again
 * (`origin_feat_unresolved`), or it holds an id no readable feat has. Nothing blocks while the feats load, except a
 * cleared grant, which needs no feats to be known.
 */
export function originFeatBlockMessage(
  background: { origin_feat: BackgroundOriginFeat | null; origin_feat_unresolved?: string | null } | null | undefined,
  features: readonly ClassFeature[] | undefined,
): string | null {
  if (!background) return null;
  if (background.origin_feat_unresolved) return clearedOriginFeatMessage(background.origin_feat_unresolved);
  if (features === undefined) return null;
  return resolveOriginFeat(background.origin_feat, features)?.feature === null ? unresolvedOriginFeatMessage() : null;
}

/** The editor's notice for a grant the migration (or an adoption) cleared: the feat it named, to pick again. */
export function clearedOriginFeatMessage(featName: string): string {
  return `This background used to grant ${featName}, which no feat here matched. Pick the feat again.`;
}
