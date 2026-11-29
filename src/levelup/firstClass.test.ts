import { describe, expect, it } from "vitest";
import { classSkillRule, firstClassMaxHp, firstClassSaves, skillPickChanges, skillPicksOwed } from "./firstClass";

describe("classSkillRule", () => {
  // Bug caught (#1309): the rule was looked up by class NAME, so a homebrew class called "Fighter" got the
  // official list. It is read from the definition alone.
  it("is the definition's own count and list, whatever the class is called", () => {
    expect(classSkillRule({ skill_choice_count: 3, skill_choices: ["arcana", "stealth"] }))
      .toEqual({ count: 3, skills: ["arcana", "stealth"] });
    expect(classSkillRule({ skill_choice_count: 2, skill_choices: [] })).toEqual({ count: 2, skills: [] });
  });
});

describe("skillPicksOwed", () => {
  const rule = { count: 2, skills: ["athletics", "history", "insight"] as const };

  // Bug caught (#1309): the picker offered skills the character already holds, so a pick could be wasted.
  it("offers the class list without the skills already held, and owes the definition's count", () => {
    const owed = skillPicksOwed({ count: rule.count, skills: [...rule.skills] }, { history: "proficient" });
    expect(owed.options).toEqual(["athletics", "insight"]);
    expect(owed.count).toBe(2);
  });

  // Bug caught (#1309): a class with no list offered nothing (or a fixed 18-skill list ignoring held skills).
  it("offers every skill not held when the class names no list", () => {
    const owed = skillPicksOwed({ count: 3, skills: [] }, { stealth: "expertise" });
    expect(owed.options).toHaveLength(17);
    expect(owed.options).not.toContain("stealth");
    expect(owed.count).toBe(3);
  });

  // Bug caught (#1309): more picks owed than skills left made Confirm unreachable.
  it("owes only what the list can still offer", () => {
    const owed = skillPicksOwed({ count: 4, skills: ["athletics", "history"] }, { athletics: "proficient" });
    expect(owed).toEqual({ options: ["history"], count: 1 });
  });
});

describe("firstClassSaves", () => {
  // Bug caught (#1309): the definition's names ("Wisdom") were written as stored keys, which the sheet does not read.
  it("returns stored keys, only those not already held", () => {
    expect(firstClassSaves(["Strength", "Constitution"], ["con"])).toEqual(["str"]);
  });
});

describe("skillPickChanges and firstClassMaxHp", () => {
  it("records each pick from nothing to proficient", () => {
    expect(skillPickChanges(["arcana"])).toEqual({ arcana: { from: null, to: "proficient" } });
  });

  // Bug caught (#1309): a first class took the average (6 + CON) instead of the hit die's maximum, as creation does.
  it("is the hit die's maximum plus CON, at least 1", () => {
    expect(firstClassMaxHp(10, 2)).toBe(12);
    expect(firstClassMaxHp(6, -9)).toBe(1);
  });
});
