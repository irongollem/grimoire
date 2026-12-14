import { SKILLS } from "@/types/party.types";
import type { SkillKey, SkillProficiencies } from "@/types/party.types";
import { NO_JACK, skillCheckAnswer, type SkillCheckSource } from "@/rules/skillCheck";
import { d20Subject, type D20Creature, type D20Extras } from "@/rules/d20";
import { activeToggles } from "@/rules/features/characterFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";
import type { AbilityScores } from "@/types/multiclass.types";
import type { Monster } from "@/types/monster.types";
import type { RunCombatant } from "@/types/encounter.types";
import { ruleExtrasOf } from "@/rules/ruleEffects";
import { d20GearOf } from "@/composables/party/d20Gear";
import type { BurdenLevel } from "@/lib/inventory/pack";
import { characterScores, type WornGear } from "@/rules/armorClass";
import { constitutionHpEffects } from "@/rules/hpMax";
import { rollPromptArgs, type RollPromptArgs } from "@/rules/rollPrompt";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import type { AbilityKey, D20Roll } from "@/systems/dnd5e/engine/effects.types";
import { reasonLabels } from "@/systems/dnd5e/engine/reasons";
import { askD20, resolveCritRange, type D20Answer } from "@/systems/dnd5e/engine/resolve";
import { pickedModes } from "@/systems/dnd5e/engine/situation";
import type { RulesetKey } from "@/types/ruleset.types";
import { levelsSpentOf } from "@/rules/levelsSpent";

/**
 * The d20 rolls the runner makes for a creature (#911 wave 4): a panel says WHAT is rolled (the test, the number the
 * sheet or stat block prints, the label) and `composeD20` asks the rule engine what the creature's conditions and
 * features make of it. The panels never fold a mode or a bonus in themselves, so a poisoned goblin rolls at
 * disadvantage whichever button was pressed.
 */
export type RunnerD20Test = Extract<D20Roll, { roll: "check" | "save" | "attack" }>;

export interface RunnerD20Ask {
  test: RunnerD20Test;
  /** The number added to the die before conditions and features: the stat block's, or the sheet's (ability modifier and proficiency, never Jack of All Trades or Exhaustion, which the answer adds). */
  base: number;
  label: string;
  /** An attack only: the lowest face its weapon's own magic makes a critical (a keen blade's 19), met with the character's own range. */
  critFrom?: number;
  /** Run when the prompt closes: whether the roll was made (false for a cancelled prompt), whether it is a critical if it hits, and whether the d20 fell on 20. */
  onResolved?: (rolled: boolean, crit?: boolean, natural20?: boolean) => void;
}

const ABILITY_KEYS: readonly AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

/** An ability key as the ability table emits it (a string), or null for one the rules do not know. */
export function abilityKeyOf(key: string): AbilityKey | null {
  const found = ABILITY_KEYS.find((k) => k === key);
  return found === undefined ? null : found;
}

/**
 * A plain ability check from the ability table. An unknown key rolls with no ability, so only effects that name none apply.
 * A character's plain check says `proficient: false` (it uses no proficiency), which is what lets Jack of All Trades apply to
 * it; a stat block's says nothing, since what a monster is proficient in is not known.
 */
export function abilityCheckAsk(key: string, label: string, base: number, facts: { proficient?: boolean } = {}): RunnerD20Ask {
  const ability = abilityKeyOf(key);
  return {
    test: { roll: "check", ...(ability === null ? {} : { ability }), ...(facts.proficient === undefined ? {} : { proficient: facts.proficient }) },
    base,
    label: `${label} Check`,
  };
}

export function abilitySaveAsk(key: string, label: string, base: number): RunnerD20Ask {
  const ability = abilityKeyOf(key);
  return { test: { roll: "save", ...(ability === null ? {} : { ability }) }, base, label: `${label} Save` };
}

/**
 * A skill check printed on a stat block ("perception": "+4"). The key is matched loosely ("Sleight of Hand"); a skill the
 * rules do not list rolls as a check with no ability.
 */
export function statBlockSkillAsk(key: string, label: string, base: number): RunnerD20Ask {
  const norm = key.trim().toLowerCase().replace(/\s+/g, "_");
  const skill = SKILLS.find((s) => s.key === norm);
  if (skill === undefined) return { test: { roll: "check", proficient: true }, base, label };
  return { test: { roll: "check", ability: skill.ability, skill: skill.key as SkillKey, proficient: true }, base, label };
}

/** A character's skill check: the sheet's own number (ability modifier and proficiency, doubled for expertise), without Jack of All Trades, which the engine adds. */
export function characterSkillAsk(source: SkillCheckSource, key: keyof SkillProficiencies, label: string): RunnerD20Ask | null {
  const answer = skillCheckAnswer(source, key, NO_JACK);
  if (answer === null) return null;
  return { test: { roll: "check", ability: answer.ability, skill: key, proficient: answer.proficient }, base: answer.base, label };
}

export function attackAsk(
  name: string,
  base: number,
  facts: { delivery?: "melee" | "ranged"; with?: "weapon" | "spell" | "unarmed"; weapon?: "melee" | "ranged" } = {},
  onResolved?: RunnerD20Ask["onResolved"],
  critFrom?: number,
): RunnerD20Ask {
  return {
    test: { roll: "attack", ...(facts.delivery === undefined ? {} : { delivery: facts.delivery }), ...(facts.with === undefined ? {} : { with: facts.with }), ...(facts.weapon === undefined ? {} : { weapon: facts.weapon }) },
    base,
    label: `${name} Attack`,
    ...(critFrom === undefined ? {} : { critFrom }),
    ...(onResolved === undefined ? {} : { onResolved }),
  };
}

/** What `composeD20` made of an ask: the one number added to the die and what the prompt is handed. */
export interface ComposedD20 {
  answer: D20Answer;
  /** The ask's base plus everything the answer adds (a feature's bonus, Jack of All Trades, 2024 Exhaustion). */
  modifier: number;
  prompt: RollPromptArgs;
  mode: RollMode;
  /** An attack's critical range: the lowest face that is a critical if the attack hits. Unset for a check or a save, which keep 20. */
  critFrom?: number;
  /** Why the roll is as it is, for the result banner. */
  reasons: string[];
}

/** The character's own range for this kind of attack (a Champion's 19 on a weapon attack only), met with the weapon's. A spell, an attack of unstated kind, gets no weapon range. */
function critRangeOf(ask: RunnerD20Ask, creature: D20Creature, ruleset: RulesetKey): number {
  const attackWith = ask.test.roll === "attack" ? ask.test.with : undefined;
  const own = resolveCritRange(d20Subject(creature), { ruleset, ...(attackWith === undefined ? {} : { attackWith }) }).value;
  return Math.min(own, ask.critFrom === undefined ? 20 : ask.critFrom);
}

/**
 * One composition per roll: the creature's conditions and features, the roll's own facts and the DM's mode, asked of the engine once.
 * The DM's mode goes in as one source among the rest (`pickedModes`), so advantage plus Poisoned is a straight roll and the prompt
 * is handed every source undecided (`rollPromptArgs`), never a mode that was already decided.
 */
export function composeD20(input: { ask: RunnerD20Ask; creature: D20Creature; ruleset: RulesetKey; dmMode: RollMode }): ComposedD20 {
  const { ask, creature, ruleset, dmMode } = input;
  const answer = askD20(d20Subject(creature), { ruleset, test: ask.test, situation: pickedModes({ dm: dmMode }) });
  return {
    answer,
    modifier: ask.base + answer.bonus,
    prompt: rollPromptArgs(answer, creature),
    mode: answer.mode,
    ...(ask.test.roll === "attack" ? { critFrom: critRangeOf(ask, creature, ruleset) } : {}),
    reasons: reasonLabels(answer.reasons, answer.mode),
  };
}

/**
 * The line that says how a d20 came out: "Disadvantage · Poisoned", the wording the attack panel uses. A straight roll with
 * nothing to say gives null; a straight roll with reasons (a cancelled pair, a flat penalty) lists them without a heading.
 */
export function modeLine(mode: RollMode, reasons: readonly string[]): string | null {
  if (mode === "normal") return reasons.length === 0 ? null : reasons.join(" · ");
  return [mode === "advantage" ? "Advantage" : "Disadvantage", ...reasons].join(" · ");
}

/** The STR, DEX and CON of the beast form a combatant wears, or null when it wears none (or the form's stat block has not loaded). */
export function wornForm(combatant: Pick<RunCombatant, "wildshape">, monsters: readonly Monster[]): Pick<AbilityScores, "str" | "dex" | "con"> | null {
  if (!combatant.wildshape) return null;
  const id = combatant.wildshape.monster_id;
  const block = monsters.find((m) => m.id === id)?.stat_block;
  return block ? { str: block.str, dex: block.dex, con: block.con } : null;
}

/**
 * What a character brings to its d20 rolls beyond its conditions: the features its classes grant (none while they have not
 * loaded), its level, proficiency bonus and scores. In a Wild Shape form the beast's STR, DEX and CON replace the character's
 * (`effectiveAbilityScores`), so an effect that scales with an ability reads the score the roll uses. What the worn gear does
 * (`gearEffects`) joins as `items`, once: a Ring of Protection's bonus reaches the save through the engine's answer and nowhere
 * else. A Wild Shape form wears nothing, so the gear is left out while one is worn. `gear` is required so no caller forgets it: what the member has on, and whether the inventory has loaded (until then an effect that asks what is worn is offered, not applied).
 */
export function memberD20Extras(
  member: Pick<PartyMember, "level" | "unspent_levels" | "proficiency_bonus" | "str" | "dex" | "con" | "int" | "wis" | "cha" | "class_choices" | "rule_effects">,
  granted: readonly GrantedFeature[] | undefined,
  form: Pick<AbilityScores, "str" | "dex" | "con"> | null,
  gear: { worn: readonly WornGear[]; ready: boolean; /** How burdened the character is under the Encumbrance rule (`useCarryBurden`); absent: the rule is off or the pack could not be weighed. */ burden?: BurdenLevel | undefined },
  /** `nextRoll`: the extras are for a roll the character makes now, so a DM's ruling for its next roll counts (#1437 t11). Left off, they are for a number that is shown or a fight resolved by the server, which a ruling must not touch. */
  options: { nextRoll?: boolean } = {},
): D20Extras {
  const features = granted === undefined ? [] : engineFeaturesOf(granted);
  const levelsSpent = levelsSpentOf(member);
  // The Constitution a worn item or feature raises moves the maximum even in a Wild Shape form (which leaves the gear itself out).
  const gearOf = d20GearOf(gear.worn, { ready: gear.ready, shaped: form !== null, burden: gear.burden });
  const conHp = constitutionHpEffects(member, { worn: gear.worn, features, levelsSpent });
  return {
    features,
    level: levelsSpent,
    proficiencyBonus: member.proficiency_bonus,
    // The toggles the character has switched on (Rage, Draw In): an effect whose `when.toggle` names one applies only while it is on.
    toggles: [...activeToggles(member.class_choices)],
    abilityScores: characterScores(member, { worn: gear.worn, features, form }),
    ...gearOf,
    ...(conHp.length === 0 ? {} : { items: [...(gearOf.items ?? []), ...conHp] }),
    // A custom rule is on the person, not on what they wear, so a Wild Shape form keeps it.
    ...ruleExtrasOf(member.rule_effects, options.nextRoll === true ? { nextRoll: true } : {}),
  };
}
