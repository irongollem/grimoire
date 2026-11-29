import { describe, expect, it } from "vitest";
import { proficiencyBonusOf } from "./proficiencyBonus";

describe("proficiencyBonusOf", () => {
  it("uses the stored bonus when there is one", () => {
    expect(proficiencyBonusOf({ proficiency_bonus: 4, levels_spent: 1 })).toBe(4);
  });

  // 2 unspent levels + Fighter 3 is a level-5 character (+3); its rules follow the 3 levels spent (+2).
  it("falls back on the levels spent on classes, not the character's level", () => {
    expect(proficiencyBonusOf({ proficiency_bonus: 0, levels_spent: 3 })).toBe(2);
    expect(proficiencyBonusOf({ proficiency_bonus: 0, levels_spent: 5 })).toBe(3);
    expect(proficiencyBonusOf({ proficiency_bonus: 0, levels_spent: 17 })).toBe(6);
  });

  it("gives a classless character the level-1 bonus", () => {
    expect(proficiencyBonusOf({ proficiency_bonus: 0, levels_spent: 0 })).toBe(2);
    expect(proficiencyBonusOf({ proficiency_bonus: 0 })).toBe(2);
  });
});
