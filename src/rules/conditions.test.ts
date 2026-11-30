import { describe, it, expect } from "vitest";
import {
  CONDITIONS,
  SPELL_EFFECT_CONDITIONS,
  getCondition,
  getConditionDescription,
  getConditionShort,
  getExhaustionLevel,
  setExhaustionLevel,
  isExhaustion,
  EXHAUSTION,
  hasCondition,
  findCondition,
  conditionNames,
  withCondition,
  withoutCondition,
  sameConditions,
} from "@/rules/conditions";

// What each Exhaustion level does to a roll or to the speed is the engine's table (`conditionEffects.test.ts`).
describe("exhaustion level storage", () => {
  it("exhaustion level storage/parsing is edition-agnostic", () => {
    expect(isExhaustion({ name: "Exhaustion", level: 3 })).toBe(true);
    expect(isExhaustion({ name: "Poisoned" })).toBe(false);
    expect(getExhaustionLevel([{ name: "Exhaustion", level: 4 }])).toBe(4);
    expect(setExhaustionLevel([], 6)).toEqual([{ name: "Exhaustion", level: 6 }]);
    expect(setExhaustionLevel([{ name: "Exhaustion", level: 6 }], 7)).toEqual([{ name: "Exhaustion", level: 6 }]); // clamped
  });
});

describe("getConditions / getCondition resolver", () => {
  it("2014 text is the SRD 5.1 per-level exhaustion table", () => {
    const cond = getCondition("Exhaustion", "2014");
    expect(cond?.description).toContain("Level 1");
    expect(cond?.description).toContain("Level 6");
  });

  it("2024 text (from the patch layer) is the SRD 5.2 uniform-penalty model", () => {
    const cond = getCondition("Exhaustion", "2024");
    expect(cond?.description).toContain("D20 Test");
    expect(cond?.description).not.toContain("Level 1");
  });

  it("returns undefined for an unknown condition name", () => {
    expect(getCondition("Not A Condition", "2014")).toBeUndefined();
  });
});

describe("getConditionDescription", () => {
  it("injects the level header for Exhaustion under both editions", () => {
    expect(getConditionDescription(EXHAUSTION, "2014", 2)).toContain("level 2 of 6");
    expect(getConditionDescription(EXHAUSTION, "2024", 2)).toContain("level 2 of 6");
  });

  it("falls back to the raw name for an unknown condition", () => {
    expect(getConditionDescription("Not A Condition", "2014")).toBe("Not A Condition");
  });
});

describe("getConditionShort", () => {
  it("2014 Exhaustion returns the matching per-level bullet", () => {
    expect(getConditionShort(EXHAUSTION, "2014", 2)).toContain("Speed halved");
  });

  it("2024 Exhaustion returns the computed uniform penalty summary", () => {
    expect(getConditionShort(EXHAUSTION, "2024", 3)).toBe("−6 to all d20 Tests, −15 ft Speed");
  });
});

describe("condition record helpers", () => {
  const src = { id: "vex", spell: "Hold Person" };

  it("hasCondition / findCondition / conditionNames read by name", () => {
    const list = [{ name: "Prone" }, { name: "Stunned", source: src }];
    expect(hasCondition(list, "Prone")).toBe(true);
    expect(hasCondition(list, "Blinded")).toBe(false);
    expect(findCondition(list, "Stunned")?.source).toEqual(src);
    expect(findCondition(list, "Blinded")).toBeUndefined();
    expect(conditionNames(list)).toEqual(["Prone", "Stunned"]);
  });

  it("withCondition replaces the same-named record in place", () => {
    const list = [{ name: "Prone" }, { name: "Stunned" }, { name: "Blinded" }];
    const next = withCondition(list, { name: "Stunned", source: src });
    expect(next).toEqual([{ name: "Prone" }, { name: "Stunned", source: src }, { name: "Blinded" }]);
    expect(list[1]).toEqual({ name: "Stunned" }); // input untouched
  });

  it("withCondition appends a new name", () => {
    expect(withCondition([{ name: "Prone" }], { name: "Blinded" })).toEqual([
      { name: "Prone" },
      { name: "Blinded" },
    ]);
  });

  it("withoutCondition drops by name", () => {
    expect(withoutCondition([{ name: "Prone" }, { name: "Blinded" }], "Prone")).toEqual([
      { name: "Blinded" },
    ]);
  });

  it("sameConditions compares records and order", () => {
    expect(sameConditions([{ name: "A" }, { name: "B" }], [{ name: "A" }, { name: "B" }])).toBe(true);
    expect(sameConditions([{ name: "A" }, { name: "B" }], [{ name: "B" }, { name: "A" }])).toBe(false);
    expect(sameConditions([{ name: "A" }], [{ name: "A", level: 1 }])).toBe(false);
    expect(sameConditions([{ name: "A" }], [])).toBe(false);
  });

  it("getExhaustionLevel is 0 when absent", () => {
    expect(getExhaustionLevel([{ name: "Prone" }])).toBe(0);
  });

  it("setExhaustionLevel keeps position and other fields", () => {
    const list = [
      { name: "Prone" },
      { name: "Exhaustion", level: 2, source: src },
      { name: "Blinded" },
    ];
    expect(setExhaustionLevel(list, 3)).toEqual([
      { name: "Prone" },
      { name: "Exhaustion", level: 3, source: src },
      { name: "Blinded" },
    ]);
  });

  it("setExhaustionLevel 0 removes the record, and clamps below 0", () => {
    const list = [{ name: "Prone" }, { name: "Exhaustion", level: 2 }];
    expect(setExhaustionLevel(list, 0)).toEqual([{ name: "Prone" }]);
    expect(setExhaustionLevel(list, -4)).toEqual([{ name: "Prone" }]);
  });

  it("setExhaustionLevel appends when absent", () => {
    expect(setExhaustionLevel([{ name: "Prone" }], 1)).toEqual([
      { name: "Prone" },
      { name: "Exhaustion", level: 1 },
    ]);
  });
});

describe("spell-effect conditions", () => {
  // Bug caught: Mage Armor offered with no words on its chip (its name echoed back), or listed among the SRD conditions.
  it("Mage Armor has its own description in both editions and is not an SRD condition", () => {
    expect(SPELL_EFFECT_CONDITIONS).toEqual(["Mage Armor"]);
    for (const ruleset of ["2014", "2024"] as const) {
      expect(getConditionDescription("Mage Armor", ruleset)).toMatch(/13 plus its Dexterity modifier/);
      expect(getCondition("Mage Armor", ruleset)).toBeUndefined();
    }
    expect((CONDITIONS as readonly string[]).includes("Mage Armor")).toBe(false);
  });
});
