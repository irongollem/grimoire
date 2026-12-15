import { abilityMod } from "./abilityScore.ts";
import { characterScores, type WornGear } from "./armorClass.ts";
import { listedSaveBonus } from "./combat/savingThrow.ts";
import { listedSkillBonus, type FormFloors } from "./skillCheck.ts";
import type { EngineFeature } from "../systems/dnd5e/engine/subject.types.ts";
import { SKILLS } from "../types/party.types.ts";
import type { SaveKey, SkillProficiencies } from "../types/party.types.ts";
import type { MonsterStatBlock } from "../types/monster.types.ts";
import type { AbilityScores } from "../types/multiclass.types.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import type { WildshapeState } from "../types/encounter.types.ts";

/**
 * A character in a Wild Shape form, worked out once for the sheet, the runner and the fight server: which scores it uses, which
 * saves and skills it is proficient in, and where the beast's printed number beats its own.
 *
 * PHB 2014 "Wild Shape": the beast's statistics replace the character's, who keeps Intelligence, Wisdom and Charisma and all its
 * skill and saving throw proficiencies, and gains the beast's. "If the creature has the same proficiency as you and the bonus in
 * its stat block is higher than yours, use the creature's bonus instead of yours."
 * SRD 5.2 "Wild Shape": the same keeping and gaining, with the character's own Proficiency Bonus, and "if a skill or saving throw
 * modifier in the Beast's stat block is higher than yours, use the one in the stat block" (no shared proficiency needed).
 *
 * The edition is the character's: Wild Shape is a class feature, which follows the character (`useRuleset`).
 */

const SAVE_KEYS: readonly SaveKey[] = ["str", "dex", "con", "int", "wis", "cha"];

/** A form's stat block, as much of it as a reader holds. */
export type FormBlock = Pick<MonsterStatBlock, "str" | "dex" | "con"> &
  Partial<Pick<MonsterStatBlock, "int" | "wis" | "cha" | "saving_throws" | "skills">>;

export type FormSheetMember = AbilityScores & {
  ruleset: RulesetKey;
  saving_throw_proficiencies?: SaveKey[];
  skill_proficiencies?: SkillProficiencies | null;
  wildshape_state?: Pick<WildshapeState, "beast_dex"> | null;
};

/** A character as its d20 numbers are worked out from: in a form, its proficiencies hold the beast's too and `form_floors` the printed numbers that may beat its own. */
export type InForm<M> = M & { form_floors?: FormFloors };

function proficienciesInForm<M extends FormSheetMember>(member: M, block: FormBlock): InForm<M> {
  const older = member.ruleset === "2014";
  const own = member.saving_throw_proficiencies ?? [];
  const floors: FormFloors = { saves: {}, skills: {} };

  const saves = [...own];
  for (const key of SAVE_KEYS) {
    const listed = listedSaveBonus(block, key);
    if (listed !== null && !own.includes(key)) saves.push(key);
    if (older) {
      if (listed !== null && own.includes(key)) floors.saves[key] = listed;
    } else {
      // A 2024 stat block prints a modifier for every save, the ones it does not list being the ability's own.
      const score = block[key];
      const printed = listed ?? (score === undefined ? null : abilityMod(score));
      if (printed !== null) floors.saves[key] = printed;
    }
  }

  const skills: SkillProficiencies = { ...member.skill_proficiencies };
  for (const { key } of SKILLS) {
    const listed = listedSkillBonus(block, key);
    if (listed === null) continue;
    const held = skills[key] === "proficient" || skills[key] === "expertise";
    if (!held) skills[key] = "proficient";
    if (!older || held) floors.skills[key] = listed;
  }

  return { ...member, saving_throw_proficiencies: saves, skill_proficiencies: skills, form_floors: floors };
}

/**
 * The character and its scores as they stand: in no form, the row and the scores its gear and features give; in a form, the form's
 * STR, DEX and CON over them (`characterScores`), with the beast's proficiencies and numbers. `block` is the form's stat block, or
 * null while it has not loaded, when the Dexterity the state keeps (`beast_dex`) is still the form's and nothing is gained yet.
 */
export function sheetInForm<M extends FormSheetMember>(
  member: M,
  block: FormBlock | null | undefined,
  from: { worn?: readonly WornGear[]; features?: readonly EngineFeature[] } = {},
): { member: InForm<M>; scores: AbilityScores; form: Pick<AbilityScores, "str" | "dex" | "con"> | null } {
  const shaped = member.wildshape_state ?? null;
  if (shaped === null) return { member, scores: characterScores(member, { ...from, form: null }), form: null };
  const form = block ?? { str: member.str, dex: shaped.beast_dex, con: member.con };
  return {
    member: block ? proficienciesInForm(member, block) : member,
    scores: characterScores(member, { ...from, form }),
    form: { str: form.str, dex: form.dex, con: form.con },
  };
}
