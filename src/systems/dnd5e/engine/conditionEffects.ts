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
  Petrified: [attackedAdv, speedZero],
  Unconscious: [attackedAdv, autoCrit, speedZero],
  Grappled: [speedZero],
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

/** Stunned stops movement in 2014 only (SRD 5.1 "can't move"; SRD 5.2 says nothing of movement); in both it is attacked with advantage. */
const BY_RULESET: Record<RulesetKey, Record<string, PassiveEffect[]>> = {
  "2014": { ...SHARED, Stunned: [attackedAdv, speedZero] },
  "2024": { ...SHARED, Stunned: [attackedAdv] },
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
  if (level >= 5) out.push(speedZero);
  return out;
}

/** The effects of the conditions on a creature, each sourced to its condition. A name the table does not know has none. */
export function conditionEffects(conditions: readonly EngineCondition[], ruleset: RulesetKey): Sourced[] {
  const out: Sourced[] = [];
  for (const condition of conditions) {
    const exhaustion = condition.name === "Exhaustion";
    const effects = exhaustion ? exhaustionEffects(ruleset, condition.level ?? 0) : BY_RULESET[ruleset][condition.name];
    if (!effects) continue;
    const source = {
      kind: "condition" as const,
      id: condition.name.toLowerCase(),
      label: exhaustion ? `Exhaustion ${condition.level ?? 0}` : condition.name,
    };
    for (const effect of effects) out.push({ effect, source });
  }
  return out;
}
