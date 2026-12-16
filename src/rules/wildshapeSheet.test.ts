import { describe, expect, it } from "vitest";
import { sheetInForm, type FormBlock, type FormSheetMember } from "./wildshapeSheet";
import { savingThrowEntries } from "./characterChecks";
import { checkAnswer, NO_JACK } from "./skillCheck";

// PB +2. WIS 14 (+2), proficient in Wisdom saves, expertise in Perception (+6), proficient in Athletics.
const member = (over: Partial<FormSheetMember> = {}) => ({
  ruleset: "2014" as const, str: 8, dex: 10, con: 10, int: 10, wis: 14, cha: 10, proficiency_bonus: 2,
  saving_throw_proficiencies: ["wis" as const],
  skill_proficiencies: { perception: "expertise" as const, athletics: "proficient" as const },
  wildshape_state: { beast_dex: 14 },
  ...over,
});
const beast: FormBlock = {
  str: 14, dex: 14, con: 12, int: 3, wis: 12, cha: 6,
  saving_throws: "Str +9, Wis +3", skills: { perception: "+7", stealth: "+6" },
};

function read(who: ReturnType<typeof member>, block: FormBlock | null = beast) {
  const { member: shaped, scores } = sheetInForm(who, block);
  const saves = savingThrowEntries(shaped, scores)!;
  const skill = (key: "perception" | "stealth" | "athletics", ability: "wis" | "dex" | "str" | "cha") =>
    checkAnswer({ source: { ...shaped, ...scores }, jack: NO_JACK, ability, skill: key }).modifier;
  return { shaped, scores, saves, skill };
}

describe("sheetInForm", () => {
  // PHB 2014 "Wild Shape": the creature's bonus applies only where you have the same proficiency.
  it("2014: a shared proficiency takes the beast's number, a gained one is scored with the character's own", () => {
    const { saves, skill } = read(member());
    // Wisdom save: shared, 2 + 2 = +4 beats the beast's +3. Strength save: gained, 2 + 2 = +4, not the beast's +9.
    expect([saves.wis.bonus, saves.str.bonus]).toEqual([4, 4]);
    // Perception: shared, the beast's +7 beats 2 + 4. Stealth: gained, DEX 2 + 2, not the beast's +6.
    expect([skill("perception", "wis"), skill("stealth", "dex")]).toEqual([7, 4]);
  });

  // SRD 5.2 "Wild Shape": "If a skill or saving throw modifier in the Beast's stat block is higher than yours, use the one in the stat block".
  it("2024: a higher printed number applies with no proficiency of one's own, and never a lower one", () => {
    const { saves, skill } = read(member({ ruleset: "2024" }));
    expect([saves.str.bonus, saves.wis.bonus, skill("stealth", "dex")]).toEqual([9, 4, 6]);
  });

  // Bug: a printed skill modifier, which is for the skill's usual ability, was taken for a check made with another.
  it("keeps the printed skill number off a check made with another ability", () => {
    expect(read(member()).skill("perception", "cha")).toBe(4);
  });

  it("keeps the character's own expertise over the beast's plain proficiency", () => {
    expect(read(member()).shaped.skill_proficiencies).toMatchObject({ perception: "expertise", athletics: "proficient", stealth: "proficient" });
  });

  it("before the form's block loads, moves only the Dexterity the state keeps", () => {
    const { scores, shaped } = read(member(), null);
    expect([scores.str, scores.dex]).toEqual([8, 14]);
    expect(shaped.skill_proficiencies).not.toHaveProperty("stealth");
  });

  it("changes nothing for a character in no form, whatever block is handed in", () => {
    const own = member({ wildshape_state: null });
    const { member: shaped, scores } = sheetInForm(own, beast);
    expect(shaped).toBe(own);
    expect(scores.str).toBe(8);
  });
});
