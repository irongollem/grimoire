import type { AbilityKey, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineFeature, EngineSubject, Wearing } from "../systems/dnd5e/engine/subject.types.ts";
import type { AppliedCondition } from "../types/condition.types.ts";
import type { BurdenLevel } from "../lib/inventory/pack.ts";
import { encumbranceEffects } from "../systems/dnd5e/optionalRules/encumbranceEffects.ts";
import { subjectOf } from "./features/classEngine.ts";

/**
 * What a d20 question needs to know about a creature (#911 wave 4): its conditions, and, where they matter, the features
 * it holds and the numbers an effect can scale with. Structural, so a combatant, a party member and a bare list of
 * conditions all fill it. Edge-importable.
 */
export interface D20Creature {
  conditions: readonly AppliedCondition[];
  /** Features it holds (`engineFeaturesOf`): their `d20_mode`, `d20_bonus` and `d20_floor` effects join the roll. */
  features?: readonly EngineFeature[];
  level?: number;
  proficiencyBonus?: number;
  abilityScores?: Record<AbilityKey, number>;
  /** The toggles switched on (`activeToggles(class_choices)`, keyed by the granting feature's `toggle.key`): an effect whose `when.toggle` names one applies. */
  toggles?: readonly string[];
  /**
   * What its worn gear does (`gearEffects(gear).effects`): the Ring of Protection's save bonus, the Stealth disadvantage of
   * noisy armour. Already decided as the gear stands (equipped, attuned), so the engine collects them as they are. A save
   * takes an item's bonus from here and nowhere else.
   */
  items?: readonly Sourced[];
  /**
   * What the custom rules of its table do to it now (`ruleExtrasOf(member.rule_effects)`, #911 wave 7): a tracker's level
   * is a person's condition, not a worn thing, so a Wild Shaped character keeps them. Joins `items` in the engine's `extra`.
   */
  rules?: readonly Sourced[];
  /**
   * How burdened the character is, when the table plays with the Encumbrance variant and the pack could be weighed (`memberBurden`).
   * Absent: the rule is off, or the weight is not known, in which case nothing is claimed. Not a worn thing, so a Wild Shape form keeps it.
   */
  burden?: BurdenLevel;
  /** The value of each custom rule's tracker by the rule's id, for an amount that reads one (`ruleExtrasOf`). */
  trackers?: Readonly<Record<string, number>>;
  /**
   * What it wears (`wearingOf(gear)`), so an effect's `when.armor` or `when.shield` is judged true to life. "unknown": its gear is
   * not read, so such an effect is offered, not applied. Absent: nothing worn, as for a monster.
   */
  wearing?: Wearing | "unknown";
}

/**
 * The part of a creature a fight adds to its conditions: what `ResolutionContext.creatureFor` answers, so a roll in a
 * fight sees the features of the creature rolling. Absent for a creature the fight knows nothing more about.
 */
export type D20Extras = Omit<D20Creature, "conditions">;

/**
 * The engine's subject for a d20 question: its conditions and features, with the abilities it was given. A number that was
 * not given is the neutral one (proficiency bonus 0, level 1, every score 10), so an effect that scales with it adds
 * nothing rather than a guess.
 */
export function d20Subject(creature: D20Creature): EngineSubject {
  const base = {
    ...(creature.abilityScores === undefined ? {} : { abilityScores: creature.abilityScores }),
    ...(creature.toggles === undefined ? {} : { toggles: creature.toggles }),
  };
  const extra = [...(creature.items === undefined ? [] : creature.items), ...(creature.rules === undefined ? [] : creature.rules), ...(creature.burden === undefined ? [] : encumbranceEffects(creature.burden))];
  return {
    ...subjectOf(creature.features === undefined ? [] : creature.features, creature.proficiencyBonus === undefined ? 0 : creature.proficiencyBonus, creature.level, base),
    conditions: creature.conditions,
    ...(extra.length === 0 ? {} : { extra }),
    ...(creature.trackers === undefined ? {} : { trackers: creature.trackers }),
    ...(creature.wearing === undefined ? {} : creature.wearing === "unknown" ? { wornUnknown: true } : creature.wearing),
  };
}

/** The die a total uses: the natural roll, raised to a floor on it (Reliable Talent's "treat a roll below 10 as 10"). The natural roll itself is never changed. */
export function flooredDie(natural: number, floor: number | null | undefined): number {
  return floor === null || floor === undefined ? natural : Math.max(natural, floor);
}
