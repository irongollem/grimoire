import { amountValue, holds } from "../systems/dnd5e/engine/compose.ts";
import { collectEffects } from "../systems/dnd5e/engine/collect.ts";
import type { AbilityKey, PassiveEffect, PromptTrigger, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineSubject } from "../systems/dnd5e/engine/subject.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";

/**
 * The saves a moment calls for (#911 wave 7): every `prompt_save` effect the character holds whose trigger is the moment that just came
 * (a rest, the start or end of its turn), from its features, its conditions and the custom rules of its table. A long rest asks only
 * for the long rest's saves and a short rest only for the short rest's, so a rule that checks "at a long rest" never fires twice.
 * Pure and edge-importable.
 */
export interface EffectPrompt {
  /** Stable among one moment's prompts: where it came from and its place in that source. */
  key: string;
  ability: AbilityKey;
  /** The DC the amounts come to, a tracker amount reading the rule's own value. */
  dc: number;
  /** Where it came from, as a roll names it ("Cold: Frozen"). */
  from: string;
  /** What a failure does: shown, never applied here, since what it should change is the person's call to make. */
  onFail: readonly PassiveEffect[];
}

export function effectPrompts(subject: EngineSubject, trigger: PromptTrigger, ruleset: RulesetKey): EffectPrompt[] {
  const out: EffectPrompt[] = [];
  collectEffects(subject, { ruleset }).forEach(({ effect, source }: Sourced, index) => {
    if (effect.kind !== "prompt_save" || effect.trigger !== trigger || effect.side === "against" || !holds(effect.when, subject, ruleset)) return;
    out.push({
      key: `${source.kind}:${source.id}:${index}`,
      ability: effect.ability,
      dc: effect.dc.reduce((sum, amount) => sum + amountValue(amount, subject, source), 0),
      from: source.label,
      onFail: effect.on_fail,
    });
  });
  return out;
}
