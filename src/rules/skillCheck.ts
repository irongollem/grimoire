import { SKILLS } from "../types/party.types.ts";
import type { SkillKey, SkillProficiencies } from "../types/party.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { MonsterStatBlock } from "../types/monster.types.ts";
import { abilityMod } from "./abilityScore.ts";
import { subjectOf } from "./features/classEngine.ts";
import { resolveD20 } from "../systems/dnd5e/engine/resolve.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";

/**
 * Minimal shape needed to score a skill check — a `PartyMember` satisfies it,
 * but so does any object carrying the six scores, a proficiency bonus and the
 * proficiency map. Keeping the input structural lets `skillCheckBonus` be
 * unit-tested without fabricating a whole member.
 */
export interface SkillCheckSource extends AbilityScores {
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
 * (`skill_only` in SRD 5.2), so this only asks the engine.
 */
export function jackOfAllTradesBonus(
  jack: JackOfAllTrades,
  proficiencyBonus: number,
  check: SkillKey | "ability",
): number {
  if (jack.features.length === 0) return 0;
  return resolveD20(subjectOf(jack.features, proficiencyBonus), {
    ruleset: jack.ruleset,
    test: check === "ability" ? { roll: "check", proficient: false } : { roll: "check", skill: check, proficient: false },
  }).value.bonus;
}

/**
 * Total bonus for a skill check: ability modifier (doubled proficiency for
 * expertise, single for proficient, Jack of All Trades or nothing otherwise).
 * `overrideScores` swaps in beast STR/DEX/CON etc. while keeping the member's
 * proficiency bonus and proficiencies — the wildshape case. Returns 0 for an
 * unknown skill key.
 *
 * The one place a skill check is scored: the sheet, Hearth, the Hide action,
 * passive scores, the DM's forms and runner, and Awareness Rolls all read it.
 */
export function skillCheckBonus(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  jack: JackOfAllTrades,
  overrideScores?: AbilityScores,
): number {
  const skill = SKILLS.find((s) => s.key === skillKey);
  if (!skill) return 0;
  const score = (overrideScores ?? source)[skill.ability];
  const mod = abilityMod(score);
  const level = source.skill_proficiencies?.[skillKey] ?? "none";
  const pb = source.proficiency_bonus;
  if (level === "expertise") return mod + pb * 2;
  if (level === "proficient") return mod + pb;
  return mod + jackOfAllTradesBonus(jack, pb, skillKey);
}

/**
 * Passive score for a skill (passive Perception is `passiveScore(m, "perception", jack)`):
 * 10 plus the skill's check bonus. Same inputs as `skillCheckBonus`, so a
 * wild-shaped character's beast scores flow through `overrideScores`.
 */
export function passiveScore(
  source: SkillCheckSource,
  skillKey: keyof SkillProficiencies,
  jack: JackOfAllTrades,
  overrideScores?: AbilityScores,
): number {
  return 10 + skillCheckBonus(source, skillKey, jack, overrideScores);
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
