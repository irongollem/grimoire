import type { AiProvenance } from "@/ai/provenance";
import type { Tables, TablesInsert } from "./database.generated.ts";

export const CLERIC_DOMAINS = [
  "Arcana",
  "Death",
  "Forge",
  "Grave",
  "Knowledge",
  "Life",
  "Light",
  "Mercy",
  "Nature",
  "Order",
  "Peace",
  "Tempest",
  "Trickery",
  "Twilight",
  "War",
] as const;

export type ClericDomain = (typeof CLERIC_DOMAINS)[number];

export const DEITY_ALIGNMENTS = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "True Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
  "Unaligned",
] as const;

const ALIGNMENT_ABBREVIATIONS: Record<string, string> = {
  "lawful good": "LG",
  "neutral good": "NG",
  "chaotic good": "CG",
  "lawful neutral": "LN",
  "true neutral": "N",
  neutral: "N",
  "chaotic neutral": "CN",
  "lawful evil": "LE",
  "neutral evil": "NE",
  "chaotic evil": "CE",
};

/**
 * The two-letter tab for a god's alignment (LG … CE, N for true neutral), or
 * null for "Unaligned", free text a generator wrote, or nothing: no tab is
 * better than a wrong one (#1179).
 */
export function alignmentAbbreviation(alignment: string | null | undefined): string | null {
  if (!alignment) return null;
  return ALIGNMENT_ABBREVIATIONS[alignment.trim().toLowerCase()] ?? null;
}

// ── Pantheons ─────────────────────────────────────────────────────────────────

/**
 * A `pantheons` row. `description` is Tiptap JSON. `setting_source` is the key that seeded the row via Populate
 * Setting, null when the user made it; content we ship does not count against free-tier quotas (see `check_quota`
 * and `lib/settingContent`).
 */
export type Pantheon = Tables<"pantheons">;

export type PantheonInsert = Omit<TablesInsert<"pantheons">, "id" | "user_id" | "created_at" | "updated_at" | "demo_source">;
export type PantheonUpdate = Partial<PantheonInsert>;

// ── Deities ───────────────────────────────────────────────────────────────────

/**
 * A `deities` row. `description` is Tiptap JSON. `ai_provenance` is set when the deity was AI-generated (`edited`
 * flips on a material edit). `setting_source` is the Populate Setting key, as on a pantheon.
 */
export type Deity = Omit<Tables<"deities">, "ai_provenance" | "portrait_focal_point"> & {
  ai_provenance: AiProvenance | null;
  portrait_focal_point: { x: number; y: number } | null;
};

export type DeityInsert = Omit<
  TablesInsert<"deities">,
  "id" | "user_id" | "created_at" | "updated_at" | "demo_source" | "ai_provenance" | "portrait_focal_point"
> & {
  ai_provenance?: AiProvenance | null;
  portrait_focal_point?: { x: number; y: number } | null;
};
export type DeityUpdate = Partial<DeityInsert>;
