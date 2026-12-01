/**
 * The optional rules a fight reads from `campaign_rules` (#911 wave 10b), for the browser and the fight server alike: a plain flag each,
 * so the effect itself stays code (`flanking.ts` in `rules/fight/terrain`, `encumbranceEffects.ts`) and a campaign only says on or off.
 * Both rules default to off.
 */
export interface TableRules {
  /** DMG "Flanking": advantage on a melee attack from opposite an ally. */
  flanking: boolean;
  /** PHB variant "Encumbrance": the burden of the pack slows and hampers a character. */
  encumbrance: boolean;
}

export const NO_TABLE_RULES: TableRules = { flanking: false, encumbrance: false };

/** The `rule_key`s `tableRulesOf` reads: what a loader selects. */
export const TABLE_RULE_KEYS = ["flanking", "encumbrance"] as const;

/** The table's rules from its `campaign_rules` rows. No row is the rule's default, which is off for both. */
export function tableRulesOf(rows: readonly { rule_key: string; enabled: boolean }[]): TableRules {
  const on = (key: (typeof TABLE_RULE_KEYS)[number]) => rows.some((r) => r.rule_key === key && r.enabled);
  return { flanking: on("flanking"), encumbrance: on("encumbrance") };
}
