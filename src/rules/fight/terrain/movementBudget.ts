// How many feet a creature may still move this turn. Pure and edge-importable.
//
// The speed itself comes from `combatantSpeed` (`lib/encounters/combatantSpeed.ts`: the stat block, the sheet or the
// beast form). This applies what the conditions say about it and takes off what the turn has already used.
//
// What the conditions do to the speed is the engine's (`conditionEffects`, read through `resolveSpeed`): a speed of 0 from a
// condition (2014 PHB Appendix A, SRD 5.1 "Conditions": Grappled, Restrained, Paralyzed, Petrified, Stunned, Unconscious, and
// Exhaustion 5; 2024 SRD 5.2: Grappled, Paralyzed, Petrified, Restrained and Unconscious, with Stunned saying nothing of
// movement), 2014 Exhaustion's halving at level 2 and 2024 Exhaustion's 5 feet per level.
//
// Not handled: standing up from Prone (costs half the speed), and
// "can't benefit from any bonus to its speed" (a bonus is not modelled here at all). Dash is the caller's choice.

import { resolveSpeed, speedIsStopped } from "../../../systems/dnd5e/engine/resolve.ts";
import type { AppliedCondition } from "../../../types/condition.types.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import { d20Subject } from "../../d20.ts";

/**
 * Whether a condition on the creature sets its Speed to 0: the engine's question of whether a speed cap of 0 holds. 2014
 * Exhaustion counts (level 5 is "Speed reduced to 0", level 6 is death); under 2024 it only takes 5 feet per level off, so
 * it never sets the Speed to 0 by itself.
 */
export function speedIsZero(conditions: readonly AppliedCondition[], ruleset: RulesetKey): boolean {
  return speedIsStopped(d20Subject({ conditions }), { ruleset }).value;
}

/**
 * The feet of movement left this turn: speed, as the conditions leave it, less the feet already moved, never below 0.
 * Null when nothing says what the speed is (the caller must not guess one). `movementUsed` is the turn's tally, absent
 * until the creature has moved (it is cleared when the turn starts), which is none.
 */
export function movementBudgetFeet(input: {
  speed: number | null;
  movementUsed: number | undefined;
  conditions: readonly AppliedCondition[];
  ruleset: RulesetKey;
}): number | null {
  if (input.speed === null) return null;
  const subject = { ...d20Subject({ conditions: input.conditions }), speeds: { walk: input.speed } };
  const speed = resolveSpeed(subject, { ruleset: input.ruleset }).value;
  const used = input.movementUsed === undefined ? 0 : input.movementUsed;
  return Math.max(0, speed - used);
}
