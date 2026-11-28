import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";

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

export interface SpeciesTrait {
  name: string;
  description: string;
  /** Counts as one size larger for carrying capacity and push/drag/lift; Powerful Build and its kin (#1288). */
  carries_as_larger?: boolean;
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
  traits: SpeciesTrait[];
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
  traits: SpeciesTrait[] | null;
  languages: string[];
  tags: string[];
  source: string | null;
  subraces: SpeciesSubrace[] | null;
  image_url: string | null;
  focal_point: { x: number; y: number } | null;
  is_shapeshifter: boolean;
  natural_armor_ac?: number | null;
  granted_spells: SpeciesSpellGrant[];
  ai_provenance?: AiProvenance | null;
  created_at: string;
  updated_at: string;
}

export type SpeciesInsert = Omit<Species, "id" | "user_id" | "created_at" | "updated_at" | "campaign_id"> & { campaign_id?: string | null };
export type SpeciesUpdate = Partial<SpeciesInsert>;
