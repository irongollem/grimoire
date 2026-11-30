import { describe, expect, it } from "vitest";
import { proficiencyBonusAt, proficiencyBonusOf } from "./proficiencyBonus";

describe("proficiencyBonusAt", () => {
  it("follows the PHB table at every step, and is 2 below one spent level", () => {
    const at = (l: number) => proficiencyBonusAt(l);
    expect([at(0), at(1), at(4), at(5), at(8), at(9), at(12), at(13), at(16), at(17), at(20)]).toEqual([2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  });
});

describe("proficiencyBonusOf", () => {
  it("reads the bonus the database derived, even when levels_spent disagrees", () => {
    expect(proficiencyBonusOf({ proficiency_bonus: 4, levels_spent: 1 })).toBe(4);
  });

  it("derives from the levels spent when a caller holds only class rows", () => {
    expect(proficiencyBonusOf({ levels_spent: 5 })).toBe(3);
    expect(proficiencyBonusOf({ levels_spent: 17 })).toBe(6);
  });

  it("throws for a member row fetched without the computed field, rather than guessing 2", () => {
    expect(() => proficiencyBonusOf({})).toThrow(/select it by name/);
    expect(() => proficiencyBonusOf({ proficiency_bonus: null })).toThrow(/select it by name/);
  });
});
