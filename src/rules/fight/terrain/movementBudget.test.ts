import { describe, expect, it } from "vitest";
import type { AppliedCondition } from "../../../types/condition.types.ts";
import { movementBudgetFeet, speedIsZero } from "./movementBudget.ts";

const cond = (name: string, level?: number): AppliedCondition => (level === undefined ? { name } : { name, level });
const budget = (over: Partial<Parameters<typeof movementBudgetFeet>[0]>) => movementBudgetFeet({ speed: 30, movementUsed: undefined, ...over });

describe("the feet of movement left this turn", () => {
  it("is the speed less the feet already moved", () => {
    // 30 ft speed, 10 ft moved: 20 left. Bug: ignoring the tally, so a creature that had moved got a fresh budget.
    expect(budget({ movementUsed: 10 })).toBe(20);
    expect(budget({})).toBe(30);
  });

  it("never goes below 0 when more was moved than the speed (a Dash)", () => {
    // 45 ft moved on a 30 ft speed: 0, not -15. Bug: returning the raw difference.
    expect(budget({ movementUsed: 45 })).toBe(0);
  });

  it("says nothing when no speed is known, never a guessed one", () => {
    expect(budget({ speed: null })).toBeNull();
  });

  it("takes the composed speed as it is, so a condition that halved it is not applied a second time", () => {
    // Bug: the budget kept its own condition pass, so an Exhausted creature (composed speed already 15) was halved again to 7.
    expect(budget({ speed: 15, movementUsed: 5 })).toBe(10);
  });
});

describe("whether a condition sets the speed to 0", () => {
  it("Stunned stops a walk under 2014 but not under 2024, whose text does not mention movement", () => {
    // Bug: applying the 2014 list to a 2024 campaign, freezing a Stunned creature the book lets walk.
    expect(speedIsZero([cond("Stunned")], "2014")).toBe(true);
    expect(speedIsZero([cond("Stunned")], "2024")).toBe(false);
  });

  it("2014 Exhaustion stops at level 5, 2024 never does", () => {
    expect(speedIsZero([cond("Exhaustion", 5)], "2014")).toBe(true);
    expect(speedIsZero([cond("Exhaustion", 4)], "2014")).toBe(false);
    expect(speedIsZero([cond("Exhaustion", 5)], "2024")).toBe(false);
  });
});
