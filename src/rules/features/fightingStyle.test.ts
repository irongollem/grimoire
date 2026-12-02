import { describe, expect, it } from "vitest";
import { isFightingStyleChoice } from "./fightingStyle";
import type { ChoicePick } from "./mechanics.types";

const choice = (pick: ChoicePick) => ({ pick });

describe("isFightingStyleChoice", () => {
  it("recognises the 2014 shape, an option from the fighting_style set", () => {
    expect(isFightingStyleChoice(choice({ kind: "option", set: "fighting_style" }))).toBe(true);
  });
  // Bug caught: only the 2014 shape was asked for, so a 2024 Fighter, Paladin or Ranger never met the
  // `fighting_style_feature` prerequisite of the fighting-style feats.
  it("recognises the 2024 shape, a feat of the fighting_style category", () => {
    expect(isFightingStyleChoice(choice({ kind: "feat", categories: ["fighting_style"] }))).toBe(true);
  });
  it("is not fooled by other feat categories, any feat, or another option set", () => {
    expect(isFightingStyleChoice(choice({ kind: "feat", categories: ["general"] }))).toBe(false);
    expect(isFightingStyleChoice(choice({ kind: "feat", categories: null }))).toBe(false);
    expect(isFightingStyleChoice(choice({ kind: "option", set: "metamagic" }))).toBe(false);
  });
});
