// The numbers a printed sheet states that the rules work out: speed, hit point maximum, saves, skill bonuses, passive Perception and the scores in effect. Paper does not change when a condition
// lands, so conditions are never in them (`sheetSpeeds`, `rosterHpMax`); features and worn gear are. Pure and edge-importable.
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { D20Extras } from "./d20.ts";
import { sheetSpeeds, speedLine, type OriginSpeeds, type SpeedLine } from "./fight/creatureSpeed.ts";
import { rosterHpMax } from "./hpMax.ts";
import { passiveScore, skillCheckBonus, type SkillCheckSource } from "./skillCheck.ts";
import { savesShown, type SaveEntry } from "./characterChecks.ts";
import { SKILLS, type PartyMember, type SaveKey, type SkillKey } from "../types/party.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";

export interface SheetNumbers {
  speed: SpeedLine;
  /** The hit point maximum: the stored hit dice number plus what features and gear add. */
  hpMax: number;
  /** The six scores in effect (what the worn gear and held features set or raise over the stored ones): the abilities, saves, skills and spell numbers the sheet prints read these. */
  scores: AbilityScores;
  /** Each saving throw, with the features, gear and custom rules that add to it (`savesShown`). */
  saves: Record<SaveKey, SaveEntry>;
  /** Each skill's bonus, with the features, gear and custom rules that add to it (`skillCheckBonus`). */
  skills: Record<SkillKey, number>;
  /** Passive Perception, with the features, gear and custom rules that add to it (`passiveScore`). */
  passivePerception: number;
}

/** What a character's printed sheet states, from the character and what it holds and wears. */
export function sheetNumbers(input: {
  member: Pick<SkillCheckSource, "proficiency_bonus" | "skill_proficiencies"> & Pick<PartyMember, "saving_throw_proficiencies"> & { speed: number; max_hp: number; origin_grants: { species: OriginSpeeds | null } };
  creature: D20Extras;
  scores: AbilityScores;
  ruleset: RulesetKey;
}): SheetNumbers {
  const { member, creature, scores, ruleset } = input;
  const source = { ...scores, proficiency_bonus: member.proficiency_bonus, skill_proficiencies: member.skill_proficiencies };
  const skills = Object.fromEntries(SKILLS.map((s) => [s.key, skillCheckBonus(source, s.key, ruleset, creature)])) as Record<SkillKey, number>;
  return {
    speed: speedLine(sheetSpeeds({ member, creature, ruleset })),
    hpMax: rosterHpMax({ member, creature, ruleset }),
    scores,
    saves: savesShown(member, scores, ruleset, { ...creature, conditions: [] }),
    skills,
    passivePerception: passiveScore(source, "perception", ruleset, { ...creature, conditions: [] }),
  };
}
