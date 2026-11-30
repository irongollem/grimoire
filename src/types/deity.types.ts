import type { AiProvenance } from "@/ai/provenance";
import type { Audience } from "@/types/audience.types";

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

export interface Pantheon {
  id: string;
  user_id: string;
  campaign_id: string;
  name: string;
  description: string | null; // Tiptap JSON
  emblem_url: string | null;
  tags: string[];
  audience: Audience;
  audience_members: string[];
  /**
   * Setting key that seeded this row via Populate Setting; null when the user
   * made it. Content we ship does not count against free-tier quotas — see
   * `check_quota` and `lib/settingContent`.
   */
  setting_source?: string | null;
  created_at: string;
  updated_at: string;
}

export type PantheonInsert = Omit<Pantheon, "id" | "user_id" | "created_at" | "updated_at">;
export type PantheonUpdate = Partial<PantheonInsert>;

// ── Deities ───────────────────────────────────────────────────────────────────

export interface Deity {
  id: string;
  user_id: string;
  campaign_id: string;
  name: string;
  titles: string | null;
  alternate_names: string[];
  pantheon_id: string | null;
  alignment: string | null;
  symbol: string | null;
  symbol_image_url: string | null;
  portrait_url: string | null;
  portrait_focal_point: { x: number; y: number } | null;
  domains: string[];
  portfolio: string | null;
  description: string | null; // Tiptap JSON
  tags: string[];
  audience: Audience;
  audience_members: string[];
  /** Set when the deity was AI-generated; `edited` flips on a material edit. */
  ai_provenance?: AiProvenance | null;
  /**
   * Setting key that seeded this row via Populate Setting; null when the user
   * made it. Content we ship does not count against free-tier quotas — see
   * `check_quota` and `lib/settingContent`.
   */
  setting_source?: string | null;
  created_at: string;
  updated_at: string;
}

export type DeityInsert = Omit<Deity, "id" | "user_id" | "created_at" | "updated_at">;
export type DeityUpdate = Partial<DeityInsert>;
