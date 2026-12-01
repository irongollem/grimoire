import { describe, expect, it } from "vitest";
import {
  computeMaxPrepared,
  getDefaultSpellSlots,
  getMaxPrepared,
  spellLevelTab,
} from "./spell.types";

describe("class slot templates", () => {
  it("does not grant a single-class Artificer level-2 slots before level 5", () => {
    expect(getDefaultSpellSlots("Artificer", 3, "2014")).toEqual([{ level: 1, max: 3 }]);
    expect(getDefaultSpellSlots("Artificer", 5, "2014")).toEqual([{ level: 1, max: 4 }, { level: 2, max: 2 }]);
  });

  it("gives revised Paladins and Rangers spellcasting at level 1", () => {
    expect(getDefaultSpellSlots("Paladin", 1, "2014")).toEqual([]);
    expect(getDefaultSpellSlots("Paladin", 1, "2024")).toEqual([{ level: 1, max: 2 }]);
    expect(getDefaultSpellSlots("Ranger", 1, "2024")).toEqual([{ level: 1, max: 2 }]);
  });
});

describe("spell level bookmark tab", () => {
  it("writes a cantrip as C, not 0, and every other level as its digit", () => {
    expect(spellLevelTab(0)).toBe("C");
    expect(spellLevelTab(1)).toBe("1");
    expect(spellLevelTab(9)).toBe("9");
  });
});

// The caller hands over the levels spent on classes. A character with 2 unspent levels and Wizard 3 has a character level of 5,
// and prepares like a level-3 Wizard: reading the character's level here gave it two spells it had not earned.
describe("prepared spell count follows levels spent", () => {
  const scores = { int: 16, wis: 10, cha: 10 }; // Int +3
  it("prepares like the levels spent, not the character's level", () => {
    expect(getMaxPrepared({ levels_spent: 3, ...scores }, "Wizard")).toBe(6);
    expect(getMaxPrepared({ levels_spent: 5, ...scores }, "Wizard")).toBe(8);
  });
  it("halves levels spent for a half-caster from the class data", () => {
    const paladin = { caster_type: "prepared", prepared_ability: "int", prepared_divisor: 2 };
    expect(computeMaxPrepared({ levels_spent: 3, ...scores }, paladin, "Paladin")).toBe(4);
  });
});
