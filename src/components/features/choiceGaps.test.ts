import { describe, expect, it } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { FeatureChoice } from "@/rules/features/mechanics.types";
import { choiceGaps } from "./choiceGaps";

const style: FeatureChoice = { key: "fighting_style", label: "Fighting Style", pick: { kind: "option", set: "fighting_style" }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false };
const spell: FeatureChoice = { key: "bonus_cantrip", label: "Cantrip", pick: { kind: "spell", lists: ["Wizard"], level: 0, free_cast: false }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false };

function card(className: string, classLevel: number, levelsGained: number[], choice: FeatureChoice, id = `${className}-${choice.key}`): GrantedFeature {
  return {
    feature: { id, name: choice.label } as GrantedFeature["feature"],
    mechanics: { choices: [choice] },
    grant: { kind: "class", className, subclassName: null, classLevel, levelsGained },
    scalingValue: null,
  };
}

describe("choiceGaps", () => {
  // Bug caught (#1391): a 2014 Ranger 4 who never met the level-2 Fighting Style choice had nothing on the sheet to make it with.
  it("a Ranger 4 with no stored style owes the one Fighting Style choice", () => {
    const gaps = choiceGaps([card("Ranger", 4, [2], style)], { feats: ["x"], subclass: "Beast Master" });
    const gap = gaps.get("Ranger-fighting_style")![0]!;
    expect(gap.due.picks).toBe(1);
    expect(gap.className).toBe("Ranger");
  });

  // Bug caught: a character who had made the choice still showed the gap.
  it("owes nothing once the style is stored", () => {
    expect(choiceGaps([card("Ranger", 4, [2], style)], { fighting_style: ["dueling"] }).size).toBe(0);
  });

  // Bug caught: the gap counted a choice from a level the class has not reached.
  it("owes nothing before the level that grants the choice", () => {
    expect(choiceGaps([card("Ranger", 1, [], style)], {}).size).toBe(0);
  });

  // Bug caught: a shared stored list paid for both classes, so a Fighter/Paladin with one style never saw the second owed.
  it("one stored style pays the first class's feature only; a second class still owes its own", () => {
    const gaps = choiceGaps([card("Fighter", 3, [1], style), card("Paladin", 2, [2], style)], { fighting_style: ["dueling"] });
    expect([...gaps.keys()]).toEqual(["Paladin-fighting_style"]);
  });

  // Bug caught: a pick that writes more than class_choices (a spell) was offered with a picker that would store it half-way.
  it("does not offer picks that need more than class_choices", () => {
    expect(choiceGaps([card("Cleric", 3, [1], spell)], {}).size).toBe(0);
  });
});
