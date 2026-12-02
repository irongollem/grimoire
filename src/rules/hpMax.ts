// What a character's hit point maximum comes to: the number stored on its row (hit dice and Constitution per level, nothing else
// is in it), then what its rules add (Dwarven Toughness, Tough, a worn item), then what multiplies it (2014 Exhaustion 4 halves it).
// One answer for the sheet, the party screens, the rests, the fight's roster and its clamps. Pure and edge-importable (relative
// `.ts` imports only). Nothing here is ever written back to `party_members.max_hp`: that column stays the stored part.
import type { RuleEffectsRow } from "../types/party.types.ts";
import { ruleExtrasOf } from "./ruleEffects.ts";
import { amountValue } from "../systems/dnd5e/engine/compose.ts";
import { abilityMod, characterScores, gearEffects, wearingOf, type WornGear } from "./armorClass.ts";
import { activeToggles } from "./features/characterFeatures.ts";
import type { Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import { resolveHpMax } from "../systems/dnd5e/engine/resolve.ts";
import type { AppliedCondition } from "../types/condition.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { d20Subject, type D20Creature, type D20Extras } from "./d20.ts";
import type { RunCombatant } from "../types/encounter.types.ts";
import { withFightEffects } from "./fight/fightEffects.ts";

export interface HpMax {
  /** The maximum: the stored base, plus what the rules add, times what they multiply by, rounded down, never below 1. */
  max: number;
  /** The stored part, as the row holds it. */
  base: number;
  /** What moved it, in the engine's order: an add as its amount, a multiplier as its factor. */
  parts: { label: string; add: number | null; factor: number | null }[];
}

/** A character's maximum with everything the creature holds and every condition on it. `member.max_hp` is the stored number. */
export function characterHpMax(input: { member: { max_hp: number }; creature: D20Creature; ruleset: RulesetKey }): HpMax {
  const { member, creature, ruleset } = input;
  const subject = d20Subject(creature);
  const answer = resolveHpMax(subject, { ruleset }, member.max_hp);
  const parts = answer.reasons.map(({ effect, source }: Sourced) => ({
    label: source.label,
    add: effect.kind === "hp_max" ? effect.add.reduce((sum, amount) => sum + amountValue(amount, subject, source), 0) : null,
    factor: effect.kind === "hp_max_multiply" ? effect.factor : null,
  }));
  return { max: answer.value, base: member.max_hp, parts };
}

/**
 * The maximum a combatant is seeded with: its stored number and what its features and gear add, and NO conditions. A condition
 * is the fight's to apply (`combatantHpMax`), so baking Exhaustion in here would count it twice and keep it after it ended.
 */
export function rosterHpMax(input: { member: { max_hp: number }; creature: D20Extras; ruleset: RulesetKey }): number {
  return characterHpMax({ member: input.member, creature: { ...input.creature, conditions: [] }, ruleset: input.ruleset }).max;
}

/**
 * A combatant's maximum right now: the one it was seeded with (`rosterHpMax`, features already in) with its own conditions on it,
 * and what the fight's applied events do to it (#911 wave 7). No features are read, so the seeded number never gets them a second time.
 */
export function combatantHpMax(c: { max_hp: number; conditions: readonly AppliedCondition[]; fight_effects?: RunCombatant["fight_effects"] }, ruleset: RulesetKey): number {
  const held = c.fight_effects === undefined || c.fight_effects.length === 0;
  if (c.conditions.length === 0 && held) return c.max_hp;
  return characterHpMax({ member: { max_hp: c.max_hp }, creature: withFightEffects({ conditions: c.conditions }, c), ruleset }).max;
}

/**
 * The combatants as the tactics and the options read them: each one's `max_hp` is its maximum with its own conditions on it
 * (`combatantHpMax`) and its `hp` no higher. A read-only view for a decision (who is hurt, who breaks, how much a heal restores):
 * never hand it back to the fight as state, which keeps the seeded numbers.
 */
export function atTheirMaximum<T extends { hp: number; max_hp: number; conditions: readonly AppliedCondition[]; fight_effects?: RunCombatant["fight_effects"] }>(combatants: readonly T[], ruleset: RulesetKey): T[] {
  return combatants.map((c) => {
    const max = combatantHpMax(c, ruleset);
    return max === c.max_hp && c.hp <= max ? c : { ...c, max_hp: max, hp: shownHp(c.hp, max) };
  });
}

/** The hit points a screen shows: never above the maximum, which a condition or a lost item can lower beneath what the row holds. The row is not changed. */
export function shownHp(current: number, max: number): number {
  return Math.min(current, max);
}

/** The character's own pools for `formHpPools`: its composed maximum, and current hit points no higher than it (what the screen showed), so a hit or a heal works from the number a person saw. */
export function ownPools(member: { current_hp: number; temp_hp: number }, max: number): { current_hp: number; max_hp: number; temp_hp: number } {
  return { current_hp: shownHp(member.current_hp, max), max_hp: max, temp_hp: member.temp_hp };
}

/** A tooltip for a maximum, "45 (hit dice 40, Dwarven Toughness +5, Exhaustion 4 x0.5)". Never empty, so a reason that ends leaves no old tooltip behind. */
export function hpMaxTip(hp: HpMax): string {
  if (hp.parts.length === 0) return String(hp.max);
  const parts = hp.parts.map(({ label, add, factor }) => (add !== null ? `${label} ${add >= 0 ? "+" : "-"}${Math.abs(add)}` : `${label} x${factor}`));
  return `${hp.max} (hit dice ${hp.base}, ${parts.join(", ")})`;
}

/**
 * What a Constitution raised by gear or features does to the maximum: the stored `max_hp` was built from the stored score, so the
 * difference in modifier, once per level, comes on top (an Amulet of Health taking Con 10 to 19 is +4 a level). A Wild Shape form
 * never counts (it changes no maximum), so only gear and features are asked. Nothing when the score is untouched. One rule for
 * the server (`ownHpExtras`) and the browser (`memberD20Extras`).
 */
export function constitutionHpEffects(
  member: AbilityScores & { ruleset?: RulesetKey | null },
  from: { worn: readonly WornGear[]; features: readonly EngineFeature[]; levelsSpent: number },
): Sourced[] {
  const con = characterScores(member, { worn: from.worn, features: from.features }).con;
  const perLevel = abilityMod(con) - abilityMod(member.con);
  if (perLevel === 0) return [];
  const source = { kind: "item", id: "constitution-score", label: `Constitution ${con}` } as const;
  return [{ effect: { kind: "hp_max", add: [{ kind: "flat", value: perLevel * from.levelsSpent }] }, source }];
}

/**
 * What a character brings to its own hit point maximum, for a server that has its features and worn gear loaded: the features and
 * what the gear does and is, the levels spent, the proficiency bonus, its own scores with what its gear and features set or raise (a Wild Shape form does not change the
 * maximum) and the toggles it has on. The browser builds the same from `memberD20Extras`.
 */
export function ownHpExtras(input: {
  member: AbilityScores & { proficiency_bonus: number; class_choices: Record<string, unknown> };
  levelsSpent: number;
  features: readonly EngineFeature[];
  gear: readonly WornGear[];
  /** The member's `rule_effects`: a custom rule's level can raise or halve the maximum. */
  rules: readonly RuleEffectsRow[];
}): D20Extras {
  const { member, levelsSpent, features, gear, rules } = input;
  return {
    features,
    items: [...gearEffects(gear).effects, ...constitutionHpEffects(member, { worn: gear, features, levelsSpent })],
    wearing: wearingOf(gear),
    ...ruleExtrasOf(rules),
    level: levelsSpent,
    proficiencyBonus: member.proficiency_bonus,
    abilityScores: characterScores(member, { worn: gear, features }),
    toggles: [...activeToggles(member.class_choices)],
  };
}
