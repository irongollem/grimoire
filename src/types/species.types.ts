import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { ClassFeature } from "./feature.types.ts";
import type { FeatureMechanics } from "../rules/features/mechanics.types.ts";

export type SpeciesSize = "tiny" | "small" | "medium" | "large";

export interface SpeciesSpellGrant {
  spell_id: string | null;     // null = free player pick (e.g. High Elf cantrip)
  spell_name: string;          // display name; for free picks, describes the choice
  uses_per_day: number | null; // null = at will
  resets_on: "long_rest" | "short_rest" | null;
  min_level: number;           // character level required (default 1)
  source_label: string;        // e.g. "High Elf — Cantrip"
  subrace: string | null;      // null = all subraces; string = specific subrace name
  casting_ability?: "int" | "wis" | "cha" | null;
}

export interface SpeciesSpeed {
  walk?: number;
  fly?: number;
  swim?: number;
  climb?: number;
  burrow?: number;
}

/**
 * A species' trait is a `class_features` row of kind `species_trait` (#911 wave 3a): its words are the row's name
 * and description, and what it does is the row's `mechanics.passive` (Powerful Build counts as one size larger for
 * carrying, a darkvision trait carries a sense effect, natural armour an `ac_base`). The species lists its rows by id
 * in `features`; read them through `useSpeciesTraits`.
 */
export type SpeciesTrait = ClassFeature;

/** A species' trait rows by character level, each a feature id: the shape `system_classes.features` has. */
export type SpeciesFeatureMap = Record<string, string[]>;

/** A trait as the editor and the writers hold it: a row to create, or an existing one (its `id`) to keep or change. */
export interface SpeciesTraitDraft {
  /** The row's id, when it exists. Absent: a new row is created. */
  id?: string;
  name: string;
  description: string;
  mechanics: FeatureMechanics;
}

/**
 * A subrace (a 2014 lineage, a darakhul heritage, a gearforged chassis). Its
 * size, speed and languages are what it changes about its parent: `size`
 * replaces the parent's, `speed` replaces it mode by mode (a heritage's walk
 * 25, a Bhain Kwai's added swim 25), and `languages` are known on top of the
 * parent's. Absent means "as the parent". Read them through
 * `src/rules/speciesStats.ts`, never off the parent alone.
 */
export interface SpeciesSubrace {
  name: string;
  description: string;
  /** The subrace's trait rows by character level, like the species' own. */
  features: SpeciesFeatureMap;
  ability_score_increases?: Record<string, number | string> | null;
  size?: SpeciesSize | null;
  speed?: SpeciesSpeed | null;
  languages?: string[] | null;
}

export interface Species extends VersionedContentMetadata {
  id: string;
  user_id: string;
  campaign_id: string | null;
  name: string;
  description: string | null;    // Tiptap JSON
  size: SpeciesSize | null;
  /** Library rows carry a generated paper doll (jsonb, see @edge-shared/paperDoll/types.ts); custom species have none. Parse with parseDollSheets. */
  doll?: unknown;
  avg_height: string | null;
  avg_weight: string | null;
  speed: SpeciesSpeed | null;
  ability_score_increases: Record<string, number | string> | null;
  /** Trait rows by character level (`SpeciesFeatureMap`). */
  features: SpeciesFeatureMap;
  languages: string[];
  tags: string[];
  source: string | null;
  subraces: SpeciesSubrace[] | null;
  image_url: string | null;
  focal_point: { x: number; y: number } | null;
  is_shapeshifter: boolean;
  granted_spells: SpeciesSpellGrant[];
  ai_provenance?: AiProvenance | null;
  created_at: string;
  updated_at: string;
}

/** A subrace as it is written: its traits as drafts, which the writer turns into rows and a `features` map. */
export type SpeciesSubraceDraft = Omit<SpeciesSubrace, "features"> & { traits: SpeciesTraitDraft[] };

/**
 * A species as it is written. `features` is the writer's business: it saves each draft trait as a feature row and
 * lists the rows in the map, so a caller hands in `traits` (and each subrace's) and never ids.
 */
export type SpeciesInsert = Omit<Species, "id" | "user_id" | "created_at" | "updated_at" | "campaign_id" | "features" | "subraces">
  & { campaign_id?: string | null; traits: SpeciesTraitDraft[]; subraces: SpeciesSubraceDraft[] | null };
export type SpeciesUpdate = Partial<SpeciesInsert>;
