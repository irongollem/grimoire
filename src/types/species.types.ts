import type { Tables } from "./database.generated.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";

export type SpeciesSize = "tiny" | "small" | "medium" | "large";

export type SpeciesSpellGrant = {
  spell_id: string | null;     // null = free player pick (e.g. High Elf cantrip)
  spell_name: string;          // display name; for free picks, describes the choice
  uses_per_day: number | null; // null = at will
  resets_on: "long_rest" | "short_rest" | null;
  min_level: number;           // character level required (default 1)
  source_label: string;        // e.g. "High Elf — Cantrip"
  subrace: string | null;      // null = all subraces; string = specific subrace name
  casting_ability?: "int" | "wis" | "cha" | null;
};

export type SpeciesSpeed = {
  walk?: number;
  fly?: number;
  swim?: number;
  climb?: number;
  burrow?: number;
};

export type SpeciesTrait = {
  name: string;
  description: string;
  /** Counts as one size larger for carrying capacity and push/drag/lift; Powerful Build and its kin (#1288). */
  carries_as_larger?: boolean;
};

/**
 * A subrace (a 2014 lineage, a darakhul heritage, a gearforged chassis). Its
 * size, speed and languages are what it changes about its parent: `size`
 * replaces the parent's, `speed` replaces it mode by mode (a heritage's walk
 * 25, a Bhain Kwai's added swim 25), and `languages` are known on top of the
 * parent's. Absent means "as the parent". Read them through
 * `src/rules/speciesStats.ts`, never off the parent alone.
 */
export type SpeciesSubrace = {
  name: string;
  description: string;
  traits: SpeciesTrait[];
  ability_score_increases?: Record<string, number | string> | null;
  size?: SpeciesSize | null;
  speed?: SpeciesSpeed | null;
  languages?: string[] | null;
};

type SpeciesRow = Tables<"species">;

/** Columns a hand-built `Species` may leave out; the database always returns them. */
type SpeciesLoose =
  | "natural_armor_ac"
  | "ai_provenance"
  | "ruleset"
  | "conceptual_key"
  | "source_document_key"
  | "source_record_key"
  | "source_revision"
  | "source_license"
  | "provenance";

export type Species = Omit<
  SpeciesRow,
  SpeciesLoose | "size" | "speed" | "ability_score_increases" | "traits" | "subraces" | "focal_point" | "granted_spells"
> &
  Partial<Pick<SpeciesRow, "natural_armor_ac">> &
  VersionedContentMetadata & {
    /** Tiptap JSON in `description`. */
    size: SpeciesSize | null;
    /** Library rows carry a generated paper doll (jsonb, see @edge-shared/paperDoll/types.ts); custom species have none. Parse with parseDollSheets. */
    doll?: unknown;
    speed: SpeciesSpeed | null;
    ability_score_increases: Record<string, number | string> | null;
    traits: SpeciesTrait[] | null;
    subraces: SpeciesSubrace[] | null;
    focal_point: { x: number; y: number } | null;
    granted_spells: SpeciesSpellGrant[];
    ai_provenance?: AiProvenance | null;
  };

export type SpeciesInsert = Omit<Species, "id" | "user_id" | "created_at" | "updated_at" | "campaign_id" | "doll"> & { campaign_id?: string | null };
export type SpeciesUpdate = Partial<SpeciesInsert>;
