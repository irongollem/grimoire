import { amountValue, holds } from "../systems/dnd5e/engine/compose.ts";
import { collectEffects } from "../systems/dnd5e/engine/collect.ts";
import type { AbilityKey, PassiveEffect, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import type { EngineSubject } from "../systems/dnd5e/engine/subject.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";

/**
 * The saves a rest calls for (#911 wave 7): every `prompt_save` effect the character holds whose trigger is the rest just taken,
 * from its features, its conditions and the custom rules of its table. A long rest asks only for the long rest's saves and a short
 * rest only for the short rest's, so a rule that checks "at a long rest" never fires twice. Pure and edge-importable.
 */
export interface RestPrompt {
  /** Stable among one rest's prompts: where it came from and its place in that source. */
  key: string;
  ability: AbilityKey;
  /** The DC the amounts come to, a tracker amount reading the rule's own value. */
  dc: number;
  /** Where it came from, as a roll names it ("Cold: Frozen"). */
  from: string;
  /** What a failure does: shown, never applied here, since what it should change is the person's call to make. */
  onFail: readonly PassiveEffect[];
}

export function restPrompts(subject: EngineSubject, rest: "short" | "long", ruleset: RulesetKey): RestPrompt[] {
  const trigger = rest === "long" ? "long_rest" : "short_rest";
  const out: RestPrompt[] = [];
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
