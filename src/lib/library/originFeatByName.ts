import type { BackgroundOriginFeat } from "@/types/background.types";
import type { ClassFeature } from "@/types/feature.types";
import type { RulesetKey } from "@/types/ruleset.types";
import { slugifyKey } from "@/lib/library/open5eApi";

/**
 * A background's origin feat as a book or a model words it: a name and a variant. Only the boundaries that bring
 * content in (the Open5e importer, the background AI) hold this; what is stored is `BackgroundOriginFeat`, the id of the
 * feat row, resolved here once (#911 wave 3b). The migration `20261130034340` applied the same rule to stored rows.
 */
export interface OriginFeatName {
  name: string;
  variant: string | null;
}

/** Parses a free-text feat grant like "Magic Initiate (Cleric)" into a name + variant pair. */
export function parseOriginFeatText(text: string | null | undefined): OriginFeatName | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (match) return { name: match[1]!.trim(), variant: match[2]!.trim() };
  return { name: trimmed, variant: null };
}

/**
 * The feat row a named origin feat is, as the reference a background stores; null when no feat matches (the caller then
 * stores no grant and says so). Matches by conceptual key so renames and re-imports stay linked, and accepts only a feat
 * of the background's edition: a 2014 "Alert" shares its key with the 2024 origin feat but is a different rule. A homebrew
 * feat has no category, so a null category passes; an official non-origin feat (a General feat sharing the name) does not.
 * Among several matches an official row wins over a homebrew one.
 */
export function originFeatByName(
  origin: OriginFeatName | null | undefined,
  feats: readonly ClassFeature[],
  ruleset: RulesetKey | null,
): BackgroundOriginFeat | null {
  if (!origin) return null;
  const key = slugifyKey(origin.name);
  const matches = feats.filter((f) =>
    f.conceptual_key === key
    && f.kind === "feat"
    && (f.feat_category === "origin" || f.feat_category === null)
    && (ruleset === null || f.ruleset === null || f.ruleset === undefined || f.ruleset === ruleset));
  const feat = matches.find((f) => f.user_id === null) ?? matches[0];
  return feat ? { feature_id: feat.id, variant: origin.variant } : null;
}
