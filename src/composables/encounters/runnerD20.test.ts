import { describe, expect, it } from "vitest";
import type { Monster } from "@/types/monster.types";
import { abilityCheckAsk, abilityKeyOf, memberD20Extras, modeLine, statBlockSkillAsk, wornForm } from "./runnerD20";

const member = { class_choices: {}, level: 5, proficiency_bonus: 3, str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 10 };
const bear = { id: "bear", stat_block: { str: 19, dex: 10, con: 14 } } as unknown as Monster;

describe("wornForm and memberD20Extras", () => {
  // Bug caught: a wild-shaped druid's roll scaling with the druid's own STR instead of the beast's.
  it("takes the worn beast's STR, DEX and CON and keeps the character's other scores", () => {
    const form = wornForm({ wildshape: { monster_id: "bear" } as never }, [bear]);
    expect(memberD20Extras(member, [], form).abilityScores).toEqual({ str: 19, dex: 10, con: 14, int: 10, wis: 10, cha: 10 });
  });

  it("keeps the character's own scores when no form is worn or its stat block is missing", () => {
    expect(wornForm({ wildshape: undefined }, [bear])).toBeNull();
    expect(wornForm({ wildshape: { monster_id: "gone" } as never }, [bear])).toBeNull();
    expect(memberD20Extras(member, [], null).abilityScores).toMatchObject({ str: 8, dex: 14 });
  });
});

describe("memberD20Extras toggles", () => {
  // Bug caught: a runner roll for a character that has Rage or Draw In on ignoring the toggle.
  it("lists the toggles the character has switched on, and none otherwise", () => {
    expect(memberD20Extras({ ...member, class_choices: { rage_active: true, draw_in_active: false } }, [], null).toggles).toEqual(["rage"]);
    expect(memberD20Extras(member, [], null).toggles).toEqual([]);
  });
});

describe("modeLine", () => {
  it("names the mode and each reason, and stays silent for a straight roll nothing touched", () => {
    expect(modeLine("disadvantage", ["Poisoned"])).toBe("Disadvantage · Poisoned");
    expect(modeLine("normal", [])).toBeNull();
    expect(modeLine("normal", ["Poisoned (disadvantage)", "DM sets advantage (advantage)"])).toContain("Poisoned (disadvantage)");
  });
});

describe("the asks", () => {
  // Bug caught: a character's plain check not saying it is unproficient, so Jack of All Trades was only offered, never applied.
  it("says a character's plain check is unproficient, and a stat block's says nothing", () => {
    expect(abilityCheckAsk("dex", "DEX", 3, { proficient: false }).test).toEqual({ roll: "check", ability: "dex", proficient: false });
    expect(abilityCheckAsk("dex", "DEX", 3).test).toEqual({ roll: "check", ability: "dex" });
  });

  it("rolls a key the rules do not know with no ability, rather than as Strength", () => {
    expect(abilityKeyOf("luck")).toBeNull();
    expect(abilityCheckAsk("luck", "LCK", 1).test).toEqual({ roll: "check" });
  });

  // Bug caught: "Sleight of Hand" on a stat block missing its skill, so a feature that waits on the skill never matched.
  it("matches a stat block's skill loosely and gives it its ability", () => {
    expect(statBlockSkillAsk("Sleight of Hand", "Sleight of Hand", 5).test).toEqual({ roll: "check", ability: "dex", skill: "sleight_of_hand", proficient: true });
    expect(statBlockSkillAsk("mixology", "Mixology", 2).test).toEqual({ roll: "check", proficient: true });
  });
});
