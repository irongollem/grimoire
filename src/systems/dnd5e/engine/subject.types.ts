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
  /** What a spell's boon adds to the bearer's AC (Shield of Faith: `{ ac: 2 }`), as `AppliedCondition.grants` stores it. */
  grants?: { ac?: number };
}

/** The part of a granted feature (`GrantedFeature` in rules/features/characterFeatures.ts) the engine reads. */
export interface EngineFeature {
  feature: { id: string; name: string };
  /** The character's level in the class that grants it (`grant.classLevel`), for `level` and `by_level` amounts. */
  classLevel?: number;
  mechanics: { passive?: readonly PassiveEffect[] };
}

/** Body armour as AC reads it: the label for the breakdown, the base, and how much of the Dex modifier it lets through. */
export interface WornArmor {
  label: string;
  base: number;
  /** null: the whole modifier (light armour); a number: no more than that (medium: 2); "none": Dex does not apply (heavy). */
  dexCap: number | null | "none";
}

/** A shield as AC reads it. */
export interface WornShield {
  label: string;
  bonus: number;
}

/** What a creature has on, as a d20 question reads it: the body armour kind and the armour itself, and the shield. */
export interface Wearing {
  armor: ArmorWorn;
  wornArmor: WornArmor | null;
  shield: WornShield | null;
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
  /** The kind of body armour worn, which a `when.armor` asks about. */
  armor: ArmorWorn;
  /** The body armour itself, for the AC it sets: null or absent when none is worn (the plain 10 + Dex base then applies). */
  wornArmor?: WornArmor | null;
  /** The shield carried, or null: its bonus joins any base that allows a shield, and `when.shield` asks whether it is there. */
  shield: WornShield | null;
  /**
   * True when what the creature wears is not known (a roll asked before its gear is read): `armor` and `shield` are then not
   * a statement, so an effect with a `when.armor` or `when.shield` is not applied but offered (`D20Result.offers`).
   */
  wornUnknown?: boolean;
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
  /**
   * Facts of this one roll that are not on either creature (Dodging, a ranged attack with an enemy beside the
   * attacker, long range, the DM's mode, the player's pick, a 2024 creature surprised on its initiative): `d20_mode`
   * effects that `resolveD20` composes with everything else, so one decision covers every source. A filter on one is
   * matched against the roll like any other.
   */
  situation?: readonly Sourced[];
  /**
   * Effects that would apply if a fact of the roll were known and that the caller cannot know (Flanking with no positions on
   * the map): matched against the roll like any other, never applied, and listed in `D20Result.offers` for the person to accept.
   */
  offerable?: readonly Sourced[];
  /**
   * Effects the person has accepted from `D20Result.offers`: a part of the roll the caller could not state turned out to
   * be so, and the effect that waited on it now joins the composition (`withOffers`). Not matched against the roll again.
   */
  accepted?: readonly Sourced[];
  /** The kind of attack an `attacks_per_action` effect with `only` is asked about. */
  attacksWith?: "pact_weapon";
  /** What the attack a `crit_range` is asked about is made with. Absent: not stated, so an effect limited to one kind is not applied. */
  attackWith?: "weapon" | "unarmed" | "spell";
  /** Which movement `resolveSpeed` answers for. Absent is walking. */
  movement?: Movement;
}
