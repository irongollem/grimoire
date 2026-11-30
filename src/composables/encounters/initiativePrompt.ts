import { initiativeRoll } from "@/rules/initiative";
import type { InitiativeCreature } from "@/rules/initiative";
import type { D20Extras } from "@/rules/d20";
import { rollPromptArgs, type RollPromptArgs } from "@/rules/rollPrompt";
import type { RulesetKey } from "@/types/ruleset.types";

/**
 * What the prompt is handed for one combatant's initiative (#911 wave 4): the modifier, and every source of advantage or
 * disadvantage (a condition, a surprised 2024 creature, a feature such as Feral Instinct) undecided with its reason, so the
 * prompt composes them once with the player's pick instead of receiving a mode that was already decided. `extras` are a
 * character's features and numbers; the dice and floor they add come with the rest. The flat bonus a feature adds is already
 * in the combatant's `initiative_extra`, so `modifier` does not count it twice.
 */
export function initiativePromptArgs(combatant: InitiativeCreature, ruleset: RulesetKey, extras: D20Extras = {}): RollPromptArgs & { modifier: number } {
  const answer = initiativeRoll({ ...combatant, ...extras }, ruleset);
  return { modifier: answer.modifier, ...rollPromptArgs(answer, { ...extras, conditions: combatant.conditions }) };
}
