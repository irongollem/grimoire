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

/** What a caller that does not claim leaves out: a DM's ruling that ends at the next roll, which only a roll that takes it up may apply. */
export interface RuleReadOptions {
  nextRoll?: boolean;
}

/** The label a DM's ruling shows under: "DM's ruling (High ground on the cart)", or bare when no reason was given. */
function rulingLabel(reason: string | null | undefined): string {
  return reason === null || reason === undefined || reason.trim() === "" ? "DM's ruling" : `DM's ruling (${reason.trim()})`;
}

export function parseRuleEffects(rows: readonly RuleEffectsRow[], options: RuleReadOptions = {}): { effects: Sourced[]; trackers: Record<string, number> } {
  const effects: Sourced[] = [];
  const trackers: Record<string, number> = {};
  for (const row of rows) {
    const once = row.once_for === null || row.once_for === undefined ? null : row.once_for;
    // Safe by default: a next-roll ruling applies only where the roll will claim it, or it would persist forever on a caller that never does.
    if (once !== null && options.nextRoll !== true) continue;
    if (row.value !== null) trackers[row.rule_id] = row.value;
    const parsed = parsePassive(row.effects, []);
    if (parsed === null) continue;
    if (row.source === "dm") {
      const source = { kind: "dm" as const, id: row.rule_id, label: rulingLabel(row.reason), ...(once === null ? {} : { once: { member: once, effect: row.rule_id } }) };
      for (const effect of parsed) effects.push({ effect, source });
      continue;
    }
    const label = row.label === null ? HIDDEN_RULE_LABEL : row.label;
    for (const effect of parsed) effects.push({ effect, source: { kind: "rule", id: row.rule_id, label } });
  }
  return { effects, trackers };
}

/**
 * The rule half of a creature's d20 (`D20Creature.rules` and `.trackers`), for every builder that has a member. `rows` may be absent
 * on a read cached before the field existed, which then has no rule applying.
 */
export function ruleExtrasOf(rows: readonly RuleEffectsRow[] | undefined, options: RuleReadOptions = {}): RuleExtras {
  if (rows === undefined || rows.length === 0) return {};
  const { effects, trackers } = parseRuleEffects(rows, options);
  return { rules: effects, trackers };
}
