import type { Tables } from "./database.generated.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type {
  Activation,
  FeatAbilityIncrease,
  FeatCategory,
  FeatPrerequisites,
  FeatureKind,
  FeatureMechanics,
} from "../rules/features/mechanics.types.ts";

/** Labels for `mechanics.activation`; a feature with none is passive. */
export const ACTIVATION_LABELS: Record<Activation, string> = {
  action: "Action",
  bonus_action: "Bonus Action",
  reaction: "Reaction",
  special: "Special",
};

export const FEAT_CATEGORY_LABELS: Record<FeatCategory, string> = {
  origin: "Origin",
  general: "General",
  fighting_style: "Fighting Style",
  epic_boon: "Epic Boon",
};

type ClassFeatureRow = Tables<"class_features">;

/**
 * A class feature, subclass feature or feat. `user_id` is null on an official row (#976): everyone reads it, only the
 * admin writes it. `description` is a Tiptap JSON string.
 *
 * What the columns mean beyond their type:
 * - `repeatable`: Feats only: may be taken more than once.
 */
export type ClassFeature = Omit<
  ClassFeatureRow,
  | "kind" | "feat_category" | "prerequisites" | "ability_increase" | "mechanics" | "ai_provenance"
  | "ruleset" | "conceptual_key" | "source_document_key" | "source_record_key" | "source_revision" | "source_license" | "provenance"
  | "created_at" | "updated_at"
> &
  VersionedContentMetadata & {
    /** A feature is granted by a class or subclass; a feat is chosen. #976 */
    kind: FeatureKind;
    /** Feats only: the 2024 category. 2014 feats have none. */
    feat_category: FeatCategory | null;
    /** Feats only, as stored. Read through `parseFeatPrerequisites`; `prerequisite` is the book's wording. */
    prerequisites: FeatPrerequisites | null;
    /** Feats only, as stored. Read through `parseFeatAbilityIncrease`. */
    ability_increase: FeatAbilityIncrease | null;
    /** What the feature does. Stored jsonb: read it through `parseMechanics`, never trust its shape. */
    mechanics: FeatureMechanics;
    /** Set when the row came from the AI generator; flipped by `markEdited` on a content edit. */
    ai_provenance?: AiProvenance | null;
    created_at: string | null;
    updated_at: string | null;
  };

/** Columns the database defaults (a plain passive feature), so an insert may leave them out. */
type DefaultedColumns = "kind" | "feat_category" | "prerequisites" | "repeatable" | "ability_increase" | "mechanics";

export type ClassFeatureInsert = Omit<ClassFeature, "id" | "user_id" | "created_at" | "updated_at" | DefaultedColumns>
  & Partial<Pick<ClassFeature, DefaultedColumns>>;
export type ClassFeatureUpdate = Partial<ClassFeatureInsert>;
