import type { RulesetKey } from "../../../types/ruleset.types.ts";
import type { AbilityKey, D20Roll, Movement, PassiveEffect, SenseKind, Sourced } from "./effects.types.ts";

export type ArmorWorn = "none" | "light" | "medium" | "heavy";

/**
 * What a resolver needs to know about a creature: the minimum, so a player's sheet, a monster in a fight and the edge
 * functions can all fill it. Edge-importable: relative type imports only.
 */

export const SIZE_CATEGORIES = ["tiny", "small", "medium", "large", "huge", "gargantuan"] as const;
export type SizeCategory = (typeof SIZE_CATEGORIES)[number];

export interface EngineCondition {
  name: string;
  /** Exhaustion only. */
  level?: number;
}

/** The part of a granted feature (`GrantedFeature` in rules/features/characterFeatures.ts) the engine reads. */
export interface EngineFeature {
  feature: { id: string; name: string };
  /** The character's level in the class that grants it (`grant.classLevel`), for `level` and `by_level` amounts. */
  classLevel?: number;
  mechanics: { passive?: readonly PassiveEffect[] };
}

export interface EngineSubject {
  level: number;
  proficiencyBonus: number;
  abilityScores: Record<AbilityKey, number>;
  conditions: readonly EngineCondition[];
  /** Features the creature holds, as `grantedFeatures` returns them. */
  features: readonly EngineFeature[];
  /** Effects from sources this wave cannot see yet (items, custom rules, encounter events): collected as they are. */
  extra?: readonly Sourced[];
  armor: ArmorWorn;
  shield: boolean;
  /** An AC from the armor worn, or a natural one: a candidate base, like an `ac_base` effect that allows a shield. */
  armorAc?: number;
  /** The current value of each custom rule tracker, by the rule's id (a `tracker` amount reads its source's). */
  trackers?: Readonly<Record<string, number>>;
  /** Keys of the toggles that are switched on. */
  toggles: readonly string[];
  speeds: Partial<Record<Movement, number>>;
  senses: Partial<Record<SenseKind, number>>;
  size: SizeCategory;
  /** Attacks made when taking the Attack action, before any effect. Absent is 1. */
  attacksPerAction?: number;
}

export interface EngineContext {
  ruleset: RulesetKey;
  /** The d20 Test being rolled. `resolveD20` needs it. */
  test?: D20Roll;
  /** The creature a roll is made against: its `against` effects apply to the roll. */
  target?: EngineSubject;
  /** The kind of attack an `attacks_per_action` effect with `only` is asked about. */
  attacksWith?: "pact_weapon";
  /** Which movement `resolveSpeed` answers for. Absent is walking. */
  movement?: Movement;
}
