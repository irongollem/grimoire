import { SKILLS } from "../types/party.types.ts";
import type { SkillKey, SkillProficiencies } from "../types/party.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { MonsterStatBlock } from "../types/monster.types.ts";
import { abilityMod } from "./abilityScore.ts";
import { d20Subject, type D20Creature, type D20Extras } from "./d20.ts";
import { activeToggles } from "./features/characterFeatures.ts";
import { subjectOf } from "./features/classEngine.ts";
import type { RollMode } from "../systems/dnd5e/dice/rollMode.ts";
import type { AbilityKey, Sourced } from "../systems/dnd5e/engine/effects.types.ts";
import { askD20, resolveD20, type D20Answer } from "../systems/dnd5e/engine/resolve.ts";
import { pickedModes } from "../systems/dnd5e/engine/situation.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import type { AppliedCondition } from "../types/condition.types.ts";

/**
 * Minimal shape needed to score a skill check — a `PartyMember` satisfies it,
 * but so does any object carrying the six scores, a proficiency bonus and the
 * proficiency map. Keeping the input structural lets `skillCheckBonus` be
 * unit-tested without fabricating a whole member.
 */
export interface SkillCheckSource extends AbilityScores {
  /** A character's choices, whose switched-on toggles (`rage_active`) join its checks. Absent for a bare source (a printed number): no toggles. */
  class_choices?: Record<string, unknown>;
  proficiency_bonus: number;
  skill_proficiencies?: SkillProficiencies | null;
}

/**
 * Jack of All Trades, the Bard's 2nd-level feature: half the proficiency bonus,
 * rounded down, on a check that does not already use it. It is not a rule of
 * this module: it is a `d20_bonus` effect on a feature row (#911 wave 2b), so a
 * homebrew class can grant it from any level and a class merely named "Bard"
 * need not have it. A character's value is the features its classes grant, read
 * once and passed to every check; the bonus is whatever the engine's d20
 * resolver answers for an unproficient check.
 */
export interface JackOfAllTrades {
  readonly features: readonly EngineFeature[];
  readonly ruleset: RulesetKey;
}

/** A character whose classes grant nothing (and a stand-in while the rows load). */
export const NO_JACK: JackOfAllTrades = { features: [], ruleset: "2014" };

/** A character's Jack of All Trades, from the features its classes grant and its own edition. */
export function jackOfAllTrades(features: readonly EngineFeature[], ruleset: RulesetKey): JackOfAllTrades {
  return { features, ruleset };
}

/**
 * What Jack of All Trades adds to a check made without the proficiency bonus:
 * a check made with a skill (pass its key) or a plain `"ability"` check
 * (initiative is one). The caller decides the check does not already use the
 * proficiency bonus. Which of the two the feature covers is data on its effect
 * (`skill_only` in SRD 5.2), so this only asks the engine. `scores` are the character's, for an effect whose amount is an
 * ability modifier (the beast's, where a form is worn); required so a caller cannot forget them.
 */
export function jackOfAllTradesBonus(
  jack: JackOfAllTrades,
  proficiencyBonus: number,
  check: SkillKey | "ability",
  scores: AbilityScores,
): number {
  if (jack.features.length === 0) return 0;
  return resolveD20(subjectOf(jack.features, proficiencyBonus, 1, { abilityScores: scores }), {
    ruleset: jack.ruleset,
    test: check === "ability" ? { roll: "check", proficient: false } : { roll: "check", skill: check, proficient: false },
  }).value.bonus;
}

/** Everything one ability check or skill check comes to, from the engine: the die's mode, the number added, why. */
export type CheckAnswer = D20Answer & {
  ability: AbilityKey;
  skill?: SkillKey;
  /** Whether the check uses the proficiency bonus (a skill the character is proficient in). Jack of All Trades applies only when not. */
  proficient: boolean;
  /** The ability modifier plus the proficiency bonus (doubled for expertise): what the sheet prints before any effect. */
  base: number;
  /** `base` plus what every effect adds to this check (`bonus`: a feature's, 2024 Exhaustion's ...): the whole number added to the die. */
  modifier: number;
};

/**
 * One ability check or skill check, answered whole (#911 wave 4): the ability modifier, the proficiency bonus (doubled
 * for expertise) when the check uses it, and what the engine's d20 resolver adds for this check from the character's
 * features AND its conditions: Jack of All Trades on an unproficient check, a feature's bonus on a proficient one, the
 * 2024 Exhaustion penalty, and the mode (Poisoned's disadvantage, a feature's advantage), each with its reason.
 * `overrideScores` swaps in beast STR/DEX/CON etc. while keeping the member's proficiency bonus and proficiencies: the
 * wildshape case. A caller adds `modifier` to the die and never adds Jack of All Trades or Exhaustion again.
 */
export function checkAnswer(input: {
  source: SkillCheckSource;
  jack: JackOfAllTrades;
  ability: AbilityKey;
  skill?: SkillKey;
  overrideScores?: AbilityScores;
  /** The conditions the check is made under: a check rolled now is judged by them. Absent for a number printed on a sheet. */
  conditions?: readonly AppliedCondition[];
  /** The character's level, for an effect that scales with it. */
  level?: number;
  /** The toggles switched on, when the source holds no `class_choices` to read them from. */
  toggles?: readonly string[];
  dmMode?: RollMode;
  playerMode?: RollMode;
  /** Facts of this roll as effects (`situational`), composed with everything else. */
  situation?: readonly Sourced[];
  accepted?: readonly Sourced[];
  /** What the worn gear does and what it wears (`d20GearOf`): noisy armour's Stealth disadvantage, and the armour an effect's `when` asks about. */
  gear?: Pick<D20Creature, "items" | "wearing" | "rules" | "trackers" | "burden">;
}): CheckAnswer {
  const { source, jack, ability, skill } = input;
  const level = skill === undefined ? "none" : source.skill_proficiencies?.[skill] ?? "none";
  const proficient = level === "proficient" || level === "expertise";
  const pb = source.proficiency_bonus;
  const scores = input.overrideScores ?? source;
  const base = abilityMod(scores[ability]) + (level === "expertise" ? pb * 2 : proficient ? pb : 0);
  const answer = askD20(
    d20Subject({
      conditions: input.conditions === undefined ? [] : input.conditions,
      features: jack.features,
      proficiencyBonus: pb,
      level: input.level,
      toggles: input.toggles !== undefined ? input.toggles : source.class_choices === undefined ? [] : [...activeToggles(source.class_choices)],
      abilityScores: { str: scores.str, dex: scores.dex, con: scores.con, int: scores.int, wis: scores.wis, cha: scores.cha },
      ...input.gear,
    }),
    {
      ruleset: jack.ruleset,
      test: { roll: "check", ability, ...(skill === undefined ? {} : { skill }), proficient },
      situation: [...pickedModes({ dm: input.dmMode, player: input.playerMode }), ...(input.situation === undefined ? [] : input.situation)],
      ...(input.accepted === undefined ? {} : { accepted: input.accepted }),
    },
  );
  return { ...answer, ability, ...(skill === undefined ? {} : { skill }), proficient, base, modifier: base + answer.bonus };
}

/** `checkAnswer` for a skill: the ability is the skill's own. Null for an unknown skill key. */
export function skillCheckAnswer(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  jack: JackOfAllTrades,
  extra: { gear?: Parameters<typeof checkAnswer>[0]["gear"]; conditions?: readonly AppliedCondition[]; level?: number; toggles?: readonly string[]; overrideScores?: AbilityScores; dmMode?: RollMode; playerMode?: RollMode; situation?: readonly Sourced[]; accepted?: readonly Sourced[] } = {},
): CheckAnswer | null {
  const skill = SKILLS.find((s) => s.key === skillKey);
  if (!skill) return null;
  return checkAnswer({ source, jack, ability: skill.ability, skill: skillKey, ...extra });
}

/**
 * A skill check as the character stands, before any die: the one path every number that leaves a feature, a worn item or a
 * custom rule in goes through (#1439). `creature` is what the character brings to a d20 (`memberD20Extras` in the browser,
 * `playerD20Extras` on the server) and the conditions to read it under; it is required so that no reader can leave a bonus
 * out, and a DM's ruling for the next roll must not be in it (both builders leave it off by default).
 * `creature.abilityScores` (a Wild Shape form's, gear's) replace the source's when given. Null for an unknown skill key.
 */
export function standingCheck(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  ruleset: RulesetKey,
  creature: D20Creature,
): CheckAnswer | null {
  const { conditions, features, level, toggles, abilityScores, items, wearing, rules, trackers, burden } = creature;
  return skillCheckAnswer(source, skillKey, jackOfAllTrades(features ?? [], ruleset), {
    conditions,
    ...(level === undefined ? {} : { level }),
    ...(toggles === undefined ? {} : { toggles }),
    ...(abilityScores === undefined ? {} : { overrideScores: abilityScores }),
    gear: { items, wearing, rules, trackers, burden },
  });
}

/**
 * The bonus of a skill as a sheet or a list shows it: ability modifier, proficiency (doubled for expertise), and what
 * features, worn gear and custom rules add (`standingCheck`). No die, no mode and no conditions: it is the standing number.
 * 0 for an unknown skill key. A check that is rolled now asks `skillCheckAnswer` with the conditions.
 */
export function skillCheckBonus(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  ruleset: RulesetKey,
  creature: D20Extras,
): number {
  const answer = standingCheck(source, skillKey, ruleset, { ...creature, conditions: [] });
  return answer === null ? 0 : answer.modifier;
}

/** What advantage and disadvantage are worth to a passive score (PHB 2014 ch. 7 "Passive Checks"). */
const PASSIVE_MODE = { advantage: 5, disadvantage: -5, normal: 0 } as const;

/**
 * A character's passive score for a skill (PHB 2014 ch. 7 "Passive Checks": 10 plus everything added to the check, plus 5
 * with advantage on it or minus 5 with disadvantage), by the same derivation as the bonus. `creature.conditions` are those
 * the score is read under: the character's own where it is shown live or watched in a fight, none on paper.
 */
export function passiveScore(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  ruleset: RulesetKey,
  creature: D20Creature,
): number {
  const answer = standingCheck(source, skillKey, ruleset, creature);
  return answer === null ? 10 : 10 + answer.modifier + PASSIVE_MODE[answer.mode];
}

/** The bonus a stat block lists for a skill ("skills": { "athletics": "+5" }), or null when it lists none. Keys are matched loosely. */
export function listedSkillBonus(block: Pick<MonsterStatBlock, "skills">, skillKey: keyof SkillProficiencies): number | null {
  const listed = Object.entries(block.skills ?? {}).find(
    ([key]) => key.trim().toLowerCase().replace(/\s+/g, "_") === skillKey,
  );
  const bonus = listed ? Number.parseInt(listed[1], 10) : Number.NaN;
  return Number.isNaN(bonus) ? null : bonus;
}

/**
 * Passive score for a creature with a stat block instead of a character sheet
 * (a companion, a monster): 10 plus the bonus the block lists for the skill,
 * else 10 plus the ability modifier, since a stat block lists only the skills
 * it adds proficiency to. Blocks spell keys either way ("perception",
 * "Sleight of Hand"), so the key is matched loosely.
 */
export function statBlockPassive(
  block: Pick<MonsterStatBlock, "skills" | keyof AbilityScores>,
  skillKey: keyof SkillProficiencies,
): number {
  return 10 + statBlockSkillBonus(block, skillKey);
}

/**
 * The bonus a creature with a stat block adds to a skill check (the d20 is rolled by the caller): the bonus the block lists for
 * the skill, else the ability modifier, since a stat block lists only the skills it adds proficiency to. 0 for a key no skill has.
 */
export function statBlockSkillBonus(
  block: Pick<MonsterStatBlock, "skills" | keyof AbilityScores>,
  skillKey: keyof SkillProficiencies,
): number {
  const skill = SKILLS.find((s) => s.key === skillKey);
  if (!skill) return 0;
  return listedSkillBonus(block, skillKey) ?? abilityMod(block[skill.ability]);
}
