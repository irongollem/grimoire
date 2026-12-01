import { describe, expect, it } from "vitest";
import {
  getDefaultSpellSlots,
  SPELL_CLASSES,
} from "./spell.types";
import { SPELL_PREPARATION_2024, policyValueAtLevel } from "@/rules/spellPreparationPolicy";

const STANDARD_2024 = ["Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"] as const;

describe.each(["2014", "2024"] as const)("%s caster progression matrix", (ruleset) => {
  it.each(SPELL_CLASSES)("has a valid, isolated slot progression for %s", (className) => {
    for (let level = 1; level <= 20; level++) {
      const slots = getDefaultSpellSlots(className, level, ruleset);
      expect(slots.every((slot) => slot.level >= 1 && slot.level <= 9 && slot.max > 0)).toBe(true);
      expect(new Set(slots.map((slot) => slot.level)).size).toBe(slots.length);
      // Pact Magic is one slot level; every other table has a slot level per tier.
      if (className === "Warlock") expect(slots.length).toBeLessThanOrEqual(1);
    }
  });
});

describe("2024 preparation matrix", () => {
  it.each(STANDARD_2024)("defines all 20 levels independently for %s", (className) => {
    const policy = SPELL_PREPARATION_2024[className];
    expect(policy.prepared).toHaveLength(20);
    if (policy.cantrips) expect(policy.cantrips).toHaveLength(20);
    for (let level = 1; level <= 20; level++) {
      expect(policyValueAtLevel(policy.prepared, level)).toBeGreaterThan(0);
    }
  });
});

