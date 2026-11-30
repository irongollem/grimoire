import type { Tables } from "./database.generated.ts";

export const RULESET_KEYS = ["2014", "2024"] as const;

export type RulesetKey = (typeof RULESET_KEYS)[number];

/** Narrows a `ruleset` text column (a check constraint holds it to these two) to its union. */
export function isRulesetKey(value: string): value is RulesetKey {
  return (RULESET_KEYS as readonly string[]).includes(value);
}

/** The edition of the default game system (`DEFAULT_GAME_SYSTEM` in the registry). */
export const DEFAULT_RULESET: RulesetKey = "2024";

export const RULESET_OPTIONS: ReadonlyArray<{
  value: RulesetKey;
  label: string;
  description: string;
}> = [
  {
    value: "2014",
    label: "D&D 5e (2014)",
    description: "The original fifth-edition rules used by existing Grimoire campaigns.",
  },
  {
    value: "2024",
    label: "D&D 5e (2024)",
    description: "The revised fifth-edition rules, class progressions, and content versions.",
  },
];

// ── Ruleset reviews ───────────────────────────────────────────────────────────

/**
 * Converting a character between editions (2014⇄2024) can invalidate or newly
 * require a player choice. Rather than a per-domain boolean flag column, every
 * such case is recorded as a row here, raised by the per-character conversion
 * (`convert_party_member_ruleset`). A review belongs to the character, not to a
 * campaign, so the row carries no campaign id. Rows are select-only for
 * clients, cleared via the `acknowledge_ruleset_reviews` RPC.
 */
export type RulesetReviewFlagType = "class" | "subclass" | "spell" | "background";

/**
 * What the columns mean beyond their type:
 * - `character_spell_id`: Set for flag_type 'spell'; null otherwise.
 */
export type RulesetReview = Omit<Tables<"ruleset_reviews">, "flag_type"> & {
  /** `character_class_id` is set for flag_type 'class'/'subclass'; `character_spell_id` for 'spell'. */
  flag_type: RulesetReviewFlagType;
};
