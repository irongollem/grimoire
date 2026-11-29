// What a character's FIRST class gives that a later class does not (5e: multiclassing gives neither the saving throws
// nor the class's skill picks): its saving throws, its skill picks and a full hit die. A character made with a class
// gets these at creation; a classless one gets them from the level that opens its first class, read from the class
// definition the level is taken in and never from the class's name.

import { saveKeysFromNames } from "@/rules/characterCreation";
import { SKILLS, type LevelSkillChange, type SaveKey, type SkillKey, type SkillProficiencies } from "@/types/party.types";

/** The slice of a class definition (`system_classes`, `custom_classes`) that holds its skill rule. */
export interface SkillRuleSource {
  skill_choice_count: number;
  skill_choices: readonly string[];
}

/** How many skills a class lets a character choose, and from which list (empty = any skill). */
export interface ClassSkillRule {
  count: number;
  skills: SkillKey[];
}

export function classSkillRule(def: SkillRuleSource): ClassSkillRule {
  return { count: def.skill_choice_count, skills: def.skill_choices as SkillKey[] };
}

/** The saving throw keys the first class adds: the definition's saves the character does not already hold. */
export function firstClassSaves(definitionSaves: readonly string[], held: readonly SaveKey[]): SaveKey[] {
  return saveKeysFromNames(definitionSaves).filter((key) => !held.includes(key));
}

/**
 * The skills the player may pick from and how many they owe. A skill the character already holds cannot be picked
 * again, and a list shorter than the count owes only what it can offer, so Confirm can always be reached.
 */
export function skillPicksOwed(
  rule: ClassSkillRule,
  held: SkillProficiencies,
): { options: SkillKey[]; count: number } {
  const pool = rule.skills.length > 0 ? rule.skills : SKILLS.map((s) => s.key);
  const options = pool.filter((key) => (held[key] ?? "none") === "none");
  return { options, count: Math.min(rule.count, options.length) };
}

/** The level's skill changes for the picks: each goes from nothing to proficient. */
export function skillPickChanges(picks: readonly SkillKey[]): Record<string, LevelSkillChange> {
  const changes: Record<string, LevelSkillChange> = {};
  for (const key of picks) changes[key] = { from: null, to: "proficient" };
  return changes;
}

/** A first class opens on the hit die's maximum plus CON, which is what creation gives (at least 1). */
export function firstClassMaxHp(hitDie: number, conMod: number): number {
  return Math.max(1, hitDie + conMod);
}
