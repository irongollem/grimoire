import { useOwnSaveRoll } from "@/composables/encounters/useEventSaves";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { d20Subject } from "@/rules/d20";
import { effectPrompts, type EffectPrompt } from "@/rules/effectPrompts";
import type { PartyMember } from "@/types/party.types";

/**
 * The saves a rest just taken calls for. Pass the character as the rest left it (read again after the rest): a rest moves a
 * tracker, and a tracker decides what applies.
 */
export function useRestSaves() {
  const withRolls = useRollsAtTheRoll();
  const rollOwnSave = useOwnSaveRoll();
  const { ruleset } = useTableRuleset();

  /** What a character's features, conditions and table rules hold for this rest. */
  const promptsFor = (member: PartyMember, rest: "short" | "long"): Promise<EffectPrompt[]> =>
    withRolls(member, async (rolls) => effectPrompts(d20Subject(rolls.creature()), rest === "long" ? "long_rest" : "short_rest", ruleset.value));

  /** One of the rest's saves, rolled as the sheet rolls that save. Null when the roll is cancelled. */
  const rollSave = (member: PartyMember, prompt: EffectPrompt): Promise<number | null> => rollOwnSave(member, prompt.ability);

  return { promptsFor, rollSave };
}
