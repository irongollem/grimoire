import { abilityMod } from "@/rules/weaponAttack";
import { savingThrowEntries, savingThrowShown } from "@/rules/characterChecks";
import { saveRollMode } from "@/rules/combat/savingThrow";
import type { D20Creature } from "@/rules/d20";
import { activeToggles } from "@/rules/features/characterFeatures";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import { rollPromptArgs, type RollPromptArgs } from "@/rules/rollPrompt";
import { checkAnswer, jackOfAllTrades, type JackOfAllTrades, type SkillCheckSource } from "@/rules/skillCheck";
import type { D20Answer } from "@/systems/dnd5e/engine/resolve";
import type { RollOffer } from "@/lib/dice/diceRules";
import type { PartyMember } from "@/types/party.types";
import type { AbilityScores } from "@/types/multiclass.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { RollAsk, RollMode } from "./soloTypes";

export interface CheckBonusInput {
  member: SkillCheckSource & Pick<PartyMember, "saving_throw_proficiencies" | "conditions" | "class_choices" | "rule_effects">;
  /** The scores in effect (a Wild Shape form's STR, DEX and CON replace the character's own). */
  scores: AbilityScores;
  /** The character's level (the class rows' levels spent), for an effect that scales with it. */
  level: number;
  /** The features the character's classes grant: Jack of All Trades and any other d20 effect join the roll. */
  jack: JackOfAllTrades;
  /** The table's edition: conditions and exhaustion follow the table, not the character. */
  ruleset: RulesetKey;
  /** What the worn gear does and what it wears (`d20GearOf`): a Ring of Protection's bonus on a save. Nothing while a Wild Shape form is worn. Counted once, in the engine's answer. */
  gear: Pick<D20Creature, "items" | "wearing">;
  // The member's custom rules (`rule_effects`) are read off the member, so a caller cannot leave them out.
}

/** What the engine answers for the roll the table asked for, as the card takes it. */
export interface CheckBonus {
  /** Everything added to the d20 that is a flat number: ability, proficiency, features, 2024 Exhaustion. */
  bonus: number;
  /** Every source of advantage or disadvantage, undecided: the card decides once, with the player's own pick. */
  modes: RollMode[];
  /** Why, one line each: "Disadvantage: Poisoned", "Exhaustion 2 -4", "Bless +1d4". */
  reasons: string[];
  /** Effects that would apply if the player says so (a tick before the roll). */
  offers: RollOffer[];
  /** Dice the roll adds (Bless "1d4", Bane "-1d4"), rolled by the page and folded into the bonus sent. */
  dice: string[];
  /** A natural roll below this counts as this (Reliable Talent): the card sends it, and the server totals `max(kept, floor) + bonus`. */
  floor: number | null;
  /** A DM's rulings for the next roll that would apply: shown as if they held, and claimed by the card when the player rolls. */
  oneShots: RollPromptArgs["oneShots"];
}

/** An engine answer as the card takes it; `bonus` is the whole flat number the caller scored (the answer's own `bonus` is only what effects add). */
export function cardFromAnswer(answer: D20Answer, bonus: number, creature: D20Creature): CheckBonus {
  const args = rollPromptArgs(answer, creature);
  return {
    bonus,
    modes: args.modes,
    reasons: args.reasons,
    offers: args.offers,
    dice: args.bonusDice,
    floor: args.floor,
    oneShots: args.oneShots,
  };
}

/**
 * What the character adds to the d20 for the roll the table asked for, as the engine answers it (#911 wave 4): scored
 * exactly as the character sheet scores it, with the conditions and the granted features composed in once (Jack of All
 * Trades, the 2024 Exhaustion penalty, Poisoned's disadvantage), so the number on the card is the number on the sheet.
 *
 * A skill check is the sheet's skill bonus; when the table asks for a skill with another ability than the skill's
 * own (PHB 2014 "Variant: Skills with Different Abilities", Strength (Intimidation)) the asked ability is the one used.
 */
/** The ask for a death save: no ability, no skill; a saving throw the engine judges with `{ roll: "death_save" }` (PHB 2014 "Death Saving Throws"). */
export const DEATH_SAVE = "death_save" as const;

export function checkBonus(ask: RollAsk | typeof DEATH_SAVE, input: CheckBonusInput): CheckBonus {
  const { member, scores, ruleset } = input;
  const jack = jackOfAllTrades(input.jack.features, ruleset);
  const creature: D20Creature = {
    conditions: member.conditions,
    features: jack.features,
    proficiencyBonus: member.proficiency_bonus,
    level: input.level,
    toggles: [...activeToggles(member.class_choices)],
    abilityScores: scores,
    ...input.gear,
    ...ruleExtrasOf(member.rule_effects, { nextRoll: true }),
  };
  if (ask === DEATH_SAVE) {
    // Nothing is added to the d20: the boon die a fight gave the character is rolled by the app (`deathSaveBoonBonus`), and the natural 1 and 20 decide on the die alone.
    const answer = saveRollMode({ creature, ability: "con", ruleset, kind: "death_save" });
    return cardFromAnswer(answer, 0, creature);
  }
  if (ask.kind === "save") {
    const answer = saveRollMode({ creature, ability: ask.ability, ruleset });
    const entry = savingThrowEntries(member, scores)?.[ask.ability];
    return cardFromAnswer(answer, entry === undefined ? abilityMod(scores[ask.ability]) + answer.bonus : savingThrowShown(entry, answer), creature);
  }
  const answer = checkAnswer({ source: member, jack, ability: ask.ability, ...(ask.skill === null ? {} : { skill: ask.skill }), overrideScores: scores, conditions: member.conditions, level: input.level, gear: { ...input.gear, ...ruleExtrasOf(member.rule_effects, { nextRoll: true }) } });
  return cardFromAnswer(answer, answer.modifier, creature);
}
