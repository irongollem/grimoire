import type { Tables } from "./database.generated.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
/** The six ability scores, spelled out — matches how Open5e ships its `ability_score` benefit text. */
export const ABILITY_SCORE_KEYS = [
  "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma",
] as const;
export type AbilityScoreKey = (typeof ABILITY_SCORE_KEYS)[number];

/**
 * 2024 PHB: a background's Origin feat grant, parsed from Open5e's `feat` benefit
 * (e.g. "Magic Initiate (Cleric)" → { name: "Magic Initiate", variant: "Cleric" }).
 * The variant is the specific choice baked into the background (a class for Magic
 * Initiate, etc.) — kept separate from `name` so `name` alone matches a feat's
 * `conceptual_key` for lookup against imported `class_features` rows.
 */
export type BackgroundOriginFeat = {
  name: string;
  variant: string | null;
};

/**
 * Player character backgrounds (Acolyte, Outlander, Urchin …). Modelled on
 * the Open5e `/v1/backgrounds/` schema plus Grimoire-specific fields
 * (tags, custom image, Tiptap JSON description).
 *
 * What the columns mean beyond their type:
 * - `description` is Tiptap JSON or plain prose: what the background is narratively.
 * - `equipment` is a free-text starting-equipment list; Open5e ships it as prose.
 * - `feat_grant_name` (2024 PHB: every background grants a feat at 1st level) is a free-text name, so any ruleset
 *   or homebrew feat can be referenced; `feat_grant_description` is an optional summary of what the feat does, for
 *   in-app display.
 * - `suggested_characteristics` is a block of personality trait / ideal / bond / flaw suggestions.
 * - `source_document_key` is the book a library row (or a copy of one) belongs to: the key to label it by.
 */
type BackgroundRow = Tables<"backgrounds">;

/** Columns a hand-built `Background` may leave out; the database always returns them. */
type BackgroundLoose =
  | "source_title"
  | "source_document_key"
  | "source_url"
  | "open5e_import"
  | "ai_provenance"
  | "ruleset"
  | "conceptual_key"
  | "source_record_key"
  | "source_revision"
  | "source_license"
  | "provenance";

export type Background = Omit<
  BackgroundRow,
  BackgroundLoose | "asi_ability_trio" | "origin_feat" | "focal_point"
> &
  Partial<Pick<BackgroundRow, "source_title" | "source_url" | "open5e_import">> &
  VersionedContentMetadata & {
    /**
     * 2024 PHB: the three abilities a player chooses among for the background's
     * ability score increase (+2/+1 split or +1 to all three). Order follows the
     * source text; null for 2014 backgrounds and homebrew that grant no ASI.
     */
    asi_ability_trio: AbilityScoreKey[] | null;
    /**
     * 2024 PHB: structured form of `feat_grant_name`, parsed for lookup against
     * imported `class_features` rows. Null when the background grants no feat.
     */
    origin_feat: BackgroundOriginFeat | null;
    focal_point: { x: number; y: number } | null;
    ai_provenance?: AiProvenance | null;
  };

export type BackgroundInsert = Omit<Background, "id" | "user_id" | "created_at" | "updated_at">;
export type BackgroundUpdate = Partial<BackgroundInsert>;
