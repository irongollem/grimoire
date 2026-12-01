import type { Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { RuleEffectsRow } from "../types/party.types.ts";
import { parsePassive } from "./features/parsePassive.ts";

/**
 * What a table's custom rules do to a character now (#911 wave 7), read from `member.rule_effects`: the effects of each tracker's
 * current level, as the engine's own `PassiveEffect`s, each sourced to its rule so a roll names it ("Cold: Frozen"). The database
 * serves a DM's JSON, so an effect that does not parse is left out and never thrown: the rest still apply. Edge-importable.
 */
export interface RuleExtras {
  /** The effects, as an effect from gear is: already decided, so the engine collects them as they are. */
  rules?: readonly Sourced[];
  /** A tracker's value by its rule's id, for a `tracker` amount (a DC that grows with the tracker). */
  trackers?: Readonly<Record<string, number>>;
}

/** The label a rule the DM keeps hidden shows under: the player is told something applies, not what it is called. */
export const HIDDEN_RULE_LABEL = "A rule at this table";

export function parseRuleEffects(rows: readonly RuleEffectsRow[]): { effects: Sourced[]; trackers: Record<string, number> } {
  const effects: Sourced[] = [];
  const trackers: Record<string, number> = {};
  for (const row of rows) {
    if (row.value !== null) trackers[row.rule_id] = row.value;
    const parsed = parsePassive(row.effects, []);
    if (parsed === null) continue;
    const label = row.label === null ? HIDDEN_RULE_LABEL : row.label;
    for (const effect of parsed) effects.push({ effect, source: { kind: "rule", id: row.rule_id, label } });
  }
  return { effects, trackers };
}

/**
 * The rule half of a creature's d20 (`D20Creature.rules` and `.trackers`), for every builder that has a member. `rows` may be absent
 * on a read cached before the field existed, which then has no rule applying.
 */
export function ruleExtrasOf(rows: readonly RuleEffectsRow[] | undefined): RuleExtras {
  if (rows === undefined || rows.length === 0) return {};
  const { effects, trackers } = parseRuleEffects(rows);
  return { rules: effects, trackers };
}
