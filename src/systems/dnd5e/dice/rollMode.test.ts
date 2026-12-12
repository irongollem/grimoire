import { describe, expect, it } from "vitest";
import { ALL_DICE } from "@/lib/dice/dice";
import { advantageAppliesTo, decideMode, explainModes, modeSuffix, withModeTag } from "./rollMode";

describe("decideMode", () => {
  it("is normal with no source and for a source that asks for nothing", () => {
    expect(decideMode([])).toBe("normal");
    expect(decideMode(["normal", "normal"])).toBe("normal");
  });

  it("keeps the mode every source agrees on, however many ask", () => {
    expect(decideMode(["advantage", "normal"])).toBe("advantage");
    expect(decideMode(["advantage", "advantage", "advantage"])).toBe("advantage");
    expect(decideMode(["normal", "disadvantage", "disadvantage"])).toBe("disadvantage");
  });

  it("cancels to normal when advantage meets disadvantage, whatever the counts (5e RAW)", () => {
    expect(decideMode(["advantage", "disadvantage"])).toBe("normal");
    expect(decideMode(["disadvantage", "advantage", "advantage"])).toBe("normal");
  });

  it("does not let a third source flip a roll the first two cancelled", () => {
    // A pairwise fold gives (adv, dis) -> normal, then normal + adv -> advantage.
    expect(decideMode(["advantage", "disadvantage", "advantage"])).toBe("normal");
  });

  it("reads a key 5e does not offer as no mode", () => {
    expect(decideMode(["bane", "advantage"])).toBe("advantage");
  });
});

describe("modeSuffix / withModeTag", () => {
  it("tags advantage and disadvantage, and nothing for normal", () => {
    expect(modeSuffix("advantage")).toBe(" (Adv)");
    expect(modeSuffix("disadvantage")).toBe(" (Dis)");
    expect(modeSuffix("normal")).toBe("");
  });

  it("swaps the old tag rather than stacking a second one on a relabelled roll", () => {
    expect(withModeTag("1d20+5 (Adv)", "disadvantage")).toBe("1d20+5 (Dis)");
    expect(withModeTag("1d20+5 (Dis)", "normal")).toBe("1d20+5");
    expect(withModeTag("1d20+5", "advantage")).toBe("1d20+5 (Adv)");
  });
});

describe("advantageAppliesTo", () => {
  it("is true for d20 and false for every other die", () => {
    expect(advantageAppliesTo(20)).toBe(true);
    for (const sides of ALL_DICE.filter((s) => s !== 20)) {
      expect(advantageAppliesTo(sides)).toBe(false);
    }
  });
});

describe("explainModes", () => {
  it("says the first die stands only when advantage and disadvantage both apply", () => {
    expect(explainModes(["advantage", "disadvantage"])).toBe("Advantage and disadvantage cancel: the first die stands.");
    expect(explainModes(["advantage"])).toContain("higher");
    expect(explainModes(["disadvantage"])).toContain("lower");
    expect(explainModes([])).toBe("");
  });
});
