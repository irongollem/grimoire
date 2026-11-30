import type { RulesetKey } from "../../../types/ruleset.types.ts";
import type { PassiveEffect, Sourced } from "./effects.types.ts";
import type { EngineCondition } from "./subject.types.ts";

/**
 * What each condition does, per ruleset, as effects: the system's own table in code (#911). It is the single place these
 * rules live: every d20 roll (`attackRollMode`, `saveRollMode`, `initiativeRoll`, the fight's rolls), the movement budget
 * and the auto-critical on a hit ask the engine, which reads this table; the predicates and condition sets that said the
 * same things beside it are gone (wave 4). `conditionEffects.test.ts` holds the table to the SRD, condition by condition.
 *
 * Not here: Dodging, which is a stance record and not one of the conditions in `CONDITIONS`, and whose advantage holds only
 * while the dodger can see the attacker, is able to act and has Speed above 0, and the attacker is not Invisible
 * (`attackRollMode` in rules/combat/attackRoll.ts). A `when` reads the bearer alone, so it cannot say "the attacker is not
 * Invisible"; the rule is worked out beside the roll and handed to the resolver as a fact of that roll
 * (`EngineContext.situation`), so it still composes with everything else once.
 */

const flat = (value: number) => ({ kind: "flat" as const, value });
const attackDis: PassiveEffect = { kind: "d20_mode", test: { roll: "attack" }, mode: "disadvantage" };
const checkDis: PassiveEffect = { kind: "d20_mode", test: { roll: "check" }, mode: "disadvantage" };
const saveDis: PassiveEffect = { kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" };
const attackedAdv: PassiveEffect = { kind: "d20_mode", side: "against", test: { roll: "attack" }, mode: "advantage" };
const speedZero: PassiveEffect = { kind: "speed", mode: "all", op: "cap", value: [flat(0)] };
/** SRD Paralyzed and Unconscious: a hit from within 5 feet is a critical hit. */
const autoCrit: PassiveEffect = { kind: "auto_crit_against", side: "against", within_feet: 5 };

/** Effects both editions share. Exhaustion is separate: it has levels and the editions differ. */
const SHARED: Record<string, PassiveEffect[]> = {
  Blinded: [attackDis, attackedAdv],
  Frightened: [attackDis, checkDis],
  Poisoned: [attackDis, checkDis],
  // SRD Prone: an attacker within 5 ft has advantage, one farther away has disadvantage.
  Prone: [
    attackDis,
    { kind: "d20_mode", side: "against", test: { roll: "attack", within_five_feet: true }, mode: "advantage" },
    { kind: "d20_mode", side: "against", test: { roll: "attack", within_five_feet: false }, mode: "disadvantage" },
  ],
  Restrained: [attackDis, { kind: "d20_mode", test: { roll: "save", abilities: ["dex"] }, mode: "disadvantage" }, attackedAdv, speedZero],
  Paralyzed: [attackedAdv, autoCrit, speedZero],
  Unconscious: [attackedAdv, autoCrit, speedZero],
  Grappled: [speedZero],
  // PHB 2014 and 2024 "Rage": resistance to bludgeoning, piercing and slashing damage, and the benefits need no heavy armor.
  // The table is keyed by name, so a Raging record put on a creature (the Barbarian's Rage, a DM's own) is all it takes.
  Raging: [{ kind: "defense", level: "resistance", damage_types: ["bludgeoning", "piercing", "slashing"], when: { armor: "not_heavy" } }],
  Invisible: [
    { kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" },
    { kind: "d20_mode", side: "against", test: { roll: "attack" }, mode: "disadvantage" },
  ],
  // PHB 2014 "Unseen Attackers and Targets": says the same as Invisible, and the two together count once.
  Hidden: [
    { kind: "d20_mode", test: { roll: "attack" }, mode: "advantage" },
    { kind: "d20_mode", side: "against", test: { roll: "attack" }, mode: "disadvantage" },
  ],
};

/**
 * The effects a spell leaves on its target that the table knows by name, the same in both editions: a record named after
 * the spell, like Bless or Shield of Faith (`AppliedCondition.grants`), but whose number is worked out by a rule and not
 * carried on the record. Mage Armor (SRD "Mage Armor": base AC 13 + Dex while not wearing armor; a shield is fine). `SPELL_EFFECT_CONDITIONS` is the list the picker offers.
 */
export const SPELL_EFFECT_CONDITIONS = ["Mage Armor"] as const;
export type SpellEffectCondition = (typeof SPELL_EFFECT_CONDITIONS)[number];

const SPELL_EFFECTS: Record<SpellEffectCondition, PassiveEffect[]> = {
  "Mage Armor": [{ kind: "ac_base", label: "Mage Armor", base: 13, add: [{ kind: "ability", ability: "dex" }], allows_shield: true, when: { armor: "none" } }],
};

/** SRD 5.1 and 5.2 Petrified: attacks against it have advantage, it cannot move, and it has resistance to all damage. */
const PETRIFIED: PassiveEffect[] = [attackedAdv, speedZero, { kind: "defense", level: "resistance", damage_types: ["all"] }];

/**
 * Stunned stops movement in 2014 only (SRD 5.1 "can't move"; SRD 5.2 says nothing of movement); in both it is attacked with advantage.
 * Petrified differs too: 2014 (SRD 5.1) is "immune to poison and disease", read here as immunity to poison damage and to the
 * Poisoned condition; 2024 (SRD 5.2) is immunity to the Poisoned condition and no more.
 */
const BY_RULESET: Record<RulesetKey, Record<string, readonly PassiveEffect[]>> = {
  "2014": {
    ...SHARED,
    ...SPELL_EFFECTS,
    Stunned: [attackedAdv, speedZero],
    Petrified: [...PETRIFIED, { kind: "defense", level: "immunity", damage_types: ["poison"] }, { kind: "condition_immunity", conditions: ["Poisoned"] }],
  },
  "2024": { ...SHARED, ...SPELL_EFFECTS, Stunned: [attackedAdv], Petrified: [...PETRIFIED, { kind: "condition_immunity", conditions: ["Poisoned"] }] },
};

/**
 * Exhaustion at `level` (1 to 6). 2014 is a table of tiers (checks at 1, half speed at 2, attacks and saves at 3,
 * no speed at 5); 2024 is a flat -2 per level on every d20 Test and -5 ft Speed per level.
 */
export function exhaustionEffects(ruleset: RulesetKey, level: number): PassiveEffect[] {
  if (level <= 0) return [];
  if (ruleset === "2024") {
    return [
      { kind: "d20_bonus", test: { roll: "any" }, add: [flat(level * -2)] },
      { kind: "speed", mode: "all", op: "add", value: [flat(level * -5)] },
    ];
  }
  const out: PassiveEffect[] = [checkDis];
  if (level >= 2) out.push({ kind: "speed", mode: "all", op: "multiply", value: [flat(0.5)] });
  if (level >= 3) out.push(attackDis, saveDis);
  if (level >= 4) out.push({ kind: "hp_max_multiply", factor: 0.5 });
  if (level >= 5) out.push(speedZero);
  return out;
}

/** What a spell's boon adds to AC (`grants.ac`, Shield of Faith: 2): the one place that number is read, for the engine's effects and for a creature that has no engine AC (a monster's printed one). */
export function boonAc(condition: Pick<EngineCondition, "grants">): number {
  const ac = condition.grants === undefined ? undefined : condition.grants.ac;
  return typeof ac === "number" ? ac : 0;
}

/** The effects of the conditions on a creature, each sourced to its condition. A name the table does not know has none, bar the AC a boon's `grants` carries. */
export function conditionEffects(conditions: readonly EngineCondition[], ruleset: RulesetKey): Sourced[] {
  const out: Sourced[] = [];
  for (const condition of conditions) {
    const exhaustion = condition.name === "Exhaustion";
    const effects = exhaustion ? exhaustionEffects(ruleset, condition.level ?? 0) : BY_RULESET[ruleset][condition.name];
    const source = {
      kind: "condition" as const,
      id: condition.name.toLowerCase(),
      label: exhaustion ? `Exhaustion ${condition.level ?? 0}` : condition.name,
    };
    for (const effect of effects ?? []) out.push({ effect, source });
    // A boon's own number (Shield of Faith: +2), named after the spell that put it there.
    const ac = boonAc(condition);
    if (ac !== 0) out.push({ effect: { kind: "ac_bonus", add: [flat(ac)] }, source });
  }
  return out;
}
