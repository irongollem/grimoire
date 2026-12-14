import type { Tables } from "./database.generated.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { SpeciesFeatureMap, SpeciesTraitDraft } from "./species.types.ts";
/** The six ability scores, spelled out — matches how Open5e ships its `ability_score` benefit text. */
export const ABILITY_SCORE_KEYS = [
  "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma",
] as const;
export type AbilityScoreKey = (typeof ABILITY_SCORE_KEYS)[number];

/**
 * 2024 PHB: the Origin feat a background grants, as the row it points at (#911 wave 3b): the id of a `class_features`
 * row of kind `feat`, and the variant baked into the background (a class for Magic Initiate, etc.). The feat's name and
 * text are the row's; nothing here is a spelling to look up.
 */
export type BackgroundOriginFeat = {
  feature_id: string;
  variant: string | null;
};

/**
 * A background's feature as the editor and the writers hold it: the same draft a species' trait is, since both are
 * `class_features` rows carrying words and rules (`kind` is set by the writer).
 */
export type BackgroundFeatureDraft = SpeciesTraitDraft;

/**
 * Player character backgrounds (Acolyte, Outlander, Urchin …). Modelled on
 * the Open5e `/v1/backgrounds/` schema plus Grimoire-specific fields
 * (tags, custom image, Tiptap JSON description).
 *
 * What the columns mean beyond their type:
 * - `description` is Tiptap JSON or plain prose: what the background is narratively.
 * - `equipment` is a free-text starting-equipment list; Open5e ships it as prose.
 * - `origin_feat_unresolved`: the origin feat granted before #911 wave 3b, when it named a feat no readable row matched:
 *   the grant was cleared and the old name kept here so the editor can say "pick the feat again". Cleared by a pick.
 * - `suggested_characteristics` is a block of personality trait / ideal / bond / flaw suggestions.
 * - `source_document_key` is the book a library row (or a copy of one) belongs to: the key to label it by.
 */
export type GearGrant = { library_item_id: string; quantity: number };
export type BackgroundLoadout = { items: GearGrant[]; coins: string[] };
export type BackgroundGrants = { a: BackgroundLoadout; b: BackgroundLoadout | null };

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
  BackgroundLoose | "equipment_grants" | "asi_ability_trio" | "features" | "origin_feat" | "focal_point"
> &
  Partial<Pick<BackgroundRow, "source_title" | "source_url" | "open5e_import">> &
  VersionedContentMetadata & {
    /**
     * 2024 PHB: the three abilities a player chooses among for the background's
     * ability score increase (+2/+1 split or +1 to all three). Order follows the
     * source text; null for 2014 backgrounds and homebrew that grant no ASI.
     */
    asi_ability_trio: AbilityScoreKey[] | null;
    /** 2024 PHB: the origin feat the background grants, by feat row id. Null when it grants none. */
    origin_feat: BackgroundOriginFeat | null;
    /**
     * The background's feature rows by character level (a `class_features` row of kind `background_feature`, at level 1),
     * the shape a class's `features` has. Read the rows through `useBackgroundFeatures`.
     */
    features: SpeciesFeatureMap;
    equipment_grants?: BackgroundGrants | null;
    focal_point: { x: number; y: number } | null;
    ai_provenance?: AiProvenance | null;
  };

/**
 * A background as it is written. `features` is the writer's business: it saves the draft `feature` as a feature row
 * and lists its id (`useBackgrounds`); `origin_feat_unresolved` is set only by the migration and the adoption, and a
 * write that picks a feat clears it.
 */
export type BackgroundInsert = Omit<Background, "id" | "user_id" | "created_at" | "updated_at" | "features" | "origin_feat_unresolved">
  & { feature: BackgroundFeatureDraft | null; origin_feat_unresolved?: string | null };
export type BackgroundUpdate = Partial<BackgroundInsert>;
