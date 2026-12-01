import { initiativeRoll } from "@/rules/initiative";
import type { InitiativeCreature } from "@/rules/initiative";
import type { D20Extras } from "@/rules/d20";
import { withFightEffects } from "@/rules/fight/fightEffects";
import type { RunCombatant } from "@/types/encounter.types";
import { rollPromptArgs, type RollPromptArgs } from "@/rules/rollPrompt";
import type { RulesetKey } from "@/types/ruleset.types";

/**
 * What the prompt is handed for one combatant's initiative (#911 wave 4): the modifier, and every source of advantage or
 * disadvantage (a condition, a surprised 2024 creature, a feature such as Feral Instinct) undecided with its reason, so the
 * prompt composes them once with the player's pick instead of receiving a mode that was already decided. `extras` are a
 * character's features and numbers; the dice and floor they add come with the rest. The flat bonus a feature adds is already
 * in the combatant's `initiative_extra`, so `modifier` does not count it twice.
 */
export function initiativePromptArgs(combatant: InitiativeCreature & Pick<RunCombatant, "fight_effects">, ruleset: RulesetKey, extras: D20Extras = {}): RollPromptArgs & { modifier: number } {
  // What the fight's applied events do to it (#911 wave 7) joins its custom rules: no sheet and no extras know it.
  const held = withFightEffects({ ...extras, conditions: combatant.conditions }, combatant);
  const answer = initiativeRoll({ ...combatant, ...extras, ...(held.rules === undefined ? {} : { rules: held.rules }) }, ruleset);
  return { modifier: answer.modifier, ...rollPromptArgs(answer, held) };
}
