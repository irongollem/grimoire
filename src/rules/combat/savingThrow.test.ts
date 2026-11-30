import { describe, expect, it } from "vitest";
import type { AppliedCondition } from "../../types/condition.types.ts";
import type { PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import { reasonLabels } from "../../systems/dnd5e/engine/reasons.ts";
import { autoFailsSave, listedSaveBonus, resolveSave, saveBonusFromStatBlock, saveRollMode as saveAnswer, savesAgainst } from "./savingThrow.ts";

/** The answer for a creature known by its conditions; `reasons` in words, as the fight shows them. */
function saveRollMode(input: Omit<Parameters<typeof saveAnswer>[0], "creature"> & { conditions: readonly AppliedCondition[] }) {
  const { conditions, ...rest } = input;
  const answer = saveAnswer({ ...rest, creature: { conditions } });
  return { ...answer, reasons: reasonLabels(answer.reasons, answer.mode) };
}

describe("autoFailsSave", () => {
  // SRD 5.2 "Paralyzed" / "Stunned" / "Petrified" / "Unconscious": automatically fail Strength and Dexterity saves
  it.each([
    [[{ name: "Stunned" }], "dex", true],
    [[{ name: "Paralyzed" }], "str", true],
    [[{ name: "Petrified" }], "dex", true],
    [[{ name: "Unconscious" }], "str", true],
    [[{ name: "Stunned" }], "wis", false],
    [[{ name: "Prone" }], "dex", false],
  ] as const)("%j %s", (c, a, e) => expect(autoFailsSave([...c], a)).toBe(e));
});

describe("saveRollMode", () => {
  // PHB 2014 "Restrained": disadvantage on Dexterity saving throws
  it("Restrained disadvantages Dex only", () => {
    expect(saveRollMode({ conditions: [{ name: "Restrained" }], ability: "dex", ruleset: "2014" }).mode).toBe("disadvantage");
    expect(saveRollMode({ conditions: [{ name: "Restrained" }], ability: "wis", ruleset: "2014" }).mode).toBe("normal");
  });
  it("names Restrained, not Exhaustion, as the cause of a Dex disadvantage", () => {
    const { reasons } = saveRollMode({ conditions: [{ name: "Restrained" }], ability: "dex", ruleset: "2014" });
    expect(reasons.join(" ")).toMatch(/Restrained/);
  });
  // PHB 2014 "Exhaustion" level 3: disadvantage on saving throws; 2024 replaced the table with a flat d20 penalty
  it("2014 exhaustion 3 vs 2024", () => {
    expect(saveRollMode({ conditions: [{ name: "Exhaustion", level: 3 }], ability: "con", ruleset: "2014" }).mode).toBe("disadvantage");
    expect(saveRollMode({ conditions: [{ name: "Exhaustion", level: 3 }], ability: "con", ruleset: "2024" }).mode).toBe("normal");
  });
});

describe("Dodge on a Dexterity save (PHB 2014 ch. 9 \"Dodge\")", () => {
  const dodging = { name: "Dodging" };
  it("gives advantage to a dodger that can move", () => {
    expect(saveRollMode({ conditions: [dodging], ability: "dex", ruleset: "2014" }).mode).toBe("advantage");
  });
  // Bug: only Incapacitated ended the benefit, so a Grappled dodger (Speed 0) kept its advantage.
  it("is lost when the dodger is Grappled, which sets its Speed to 0", () => {
    // Hand-worked: Grappled adds nothing to a save, so with Dodge lost the roll is straight.
    expect(saveRollMode({ conditions: [dodging, { name: "Grappled" }], ability: "dex", ruleset: "2014" }).mode).toBe("normal");
    expect(saveRollMode({ conditions: [dodging, { name: "Grappled" }], ability: "dex", ruleset: "2024" }).mode).toBe("normal");
  });
});

describe("Dodge and Exhaustion on a Dexterity save", () => {
  const dodging = { name: "Dodging" };
  // PHB 2014 ch. 9 "Dodge": lost when speed drops to 0; appendix A "Exhaustion" level 5 is speed 0. Hand-worked: Dodge is lost,
  // and level 3+ gives disadvantage on saves, so the roll is at disadvantage. Kept, Dodge's advantage would cancel it to straight.
  it("fails if a 2014 dodger at Exhaustion level 5 keeps Dodge's advantage", () => {
    expect(saveRollMode({ conditions: [dodging, { name: "Exhaustion", level: 5 }], ability: "dex", ruleset: "2014" }).mode).toBe("disadvantage");
  });
  // Level 4 still moves, so Dodge stands and cancels the level 3+ disadvantage: straight.
  it("keeps Dodge at Exhaustion level 4 under 2014", () => {
    expect(saveRollMode({ conditions: [dodging, { name: "Exhaustion", level: 4 }], ability: "dex", ruleset: "2014" }).mode).toBe("normal");
  });
  // SRD 5.2 "Exhaustion": -5 ft per level is not speed 0 at level 5 (30 ft), and 2024 has no save disadvantage: advantage.
  it("keeps Dodge at Exhaustion level 5 under 2024, which only takes 5 ft per level off", () => {
    expect(saveRollMode({ conditions: [dodging, { name: "Exhaustion", level: 5 }], ability: "dex", ruleset: "2024" }).mode).toBe("advantage");
  });
});

describe("saveRollMode stacking", () => {
  // PHB 2014 "Advantage and Disadvantage": any of each cancels to a straight roll
  it("any advantage with any disadvantage is straight, whatever the order", () => {
    // Restrained on a Dex save (dis) + DM advantage -> straight; a further source must not flip it.
    expect(saveRollMode({ conditions: [{ name: "Restrained" }, { name: "Exhaustion", level: 3 }], ability: "dex", ruleset: "2014", dmMode: "advantage" }).mode).toBe("normal");
    expect(saveRollMode({ conditions: [{ name: "Restrained" }], ability: "dex", ruleset: "2014", dmMode: "disadvantage" }).mode).toBe("disadvantage");
  });
});

describe("listedSaveBonus forms", () => {
  it.each([
    ["Con +5, Wis +3", "con", 5],
    ["Constitution +6, Wisdom +4", "wis", 4],
    ["Con+5", "con", 5],
    ["CON +5", "con", 5],
    ["Dex +3 (advantage vs. traps)", "dex", 3],
    ["Str -1", "str", -1],
    ["Str \u22121", "str", -1],
  ] as const)("%s -> %s %i", (text, ability, bonus) => {
    expect(listedSaveBonus({ saving_throws: text }, ability)).toBe(bonus);
  });
});

describe("resolveSave", () => {
  it("meets DC", () => expect(resolveSave({ d20: 8, bonus: 5, dc: 13 }).success).toBe(true));
  it("below DC", () => expect(resolveSave({ d20: 7, bonus: 5, dc: 13 }).success).toBe(false));
  // PHB 2014 "Saving Throws" / "The Natural 20": natural 1 and 20 are special on attack rolls only
  it("no nat-20 rule", () => expect(resolveSave({ d20: 20, bonus: -10, dc: 15 }).success).toBe(false));
  it("no nat-1 rule", () => expect(resolveSave({ d20: 1, bonus: 20, dc: 15 }).success).toBe(true));
  it("auto fail wins", () => expect(resolveSave({ d20: 20, bonus: 20, dc: 5, autoFail: true }).success).toBe(false));
  it("d20Bonus", () => expect(resolveSave({ d20: 10, bonus: 3, dc: 13, d20Bonus: -2 }).success).toBe(false));
});

describe("saveBonusFromStatBlock", () => {
  const block = { str: 10, dex: 14, con: 8, int: 10, wis: 10, cha: 10 };
  it("uses listed bonus", () => {
    expect(saveBonusFromStatBlock({ ...block, saving_throws: "Dex +6, Con +9, Wis +5, Cha +8" }, "con")).toBe(9);
  });
  it("falls back to modifier", () => {
    expect(saveBonusFromStatBlock({ ...block, saving_throws: "Con +5" }, "dex")).toBe(2);
    expect(saveBonusFromStatBlock(block, "con")).toBe(-1);
  });
  it("rounds the modifier of an odd score below 10 down, so 9 is -1", () => {
    expect(saveBonusFromStatBlock({ ...block, con: 9 }, "con")).toBe(-1);
  });
});

describe("listedSaveBonus", () => {
  it("returns the printed bonus, even when it equals the plain modifier", () => {
    expect(listedSaveBonus({ saving_throws: "Con +2, Wis +3" }, "con")).toBe(2);
  });
  it("is null for an ability the stat block does not list", () => {
    expect(listedSaveBonus({ saving_throws: "Con +2" }, "dex")).toBeNull();
    expect(listedSaveBonus({}, "dex")).toBeNull();
  });
});

describe("saveRollMode through the engine", () => {
  const feature = (passive: PassiveEffect[]) => [{ feature: { id: "ff", name: "Fey Ancestry" }, mechanics: { passive } }];
  const vsCharm: PassiveEffect = { kind: "d20_mode", test: { roll: "save", against: ["charmed"] }, mode: "advantage" };

  // Bug: a save that resists a condition ignored the creature's "advantage against being charmed" because it was never told what it resisted.
  it("applies an effect against a condition when the save says it resists it, and offers it when the save does not say", () => {
    const creature = { conditions: [], features: feature([vsCharm]) };
    expect(saveAnswer({ creature, ability: "wis", ruleset: "2024", against: ["Charmed"] }).mode).toBe("advantage");
    const unstated = saveAnswer({ creature, ability: "wis", ruleset: "2024" });
    expect(unstated.mode).toBe("normal");
    expect(unstated.offers).toHaveLength(1);
    expect(saveAnswer({ creature, ability: "wis", ruleset: "2024", against: [] }).offers).toEqual([]);
  });

  // Bug: the 2024 Exhaustion penalty was left off the target's save chance and off death saves, because each caller added it by hand.
  it("2024 Exhaustion is in the bonus of a save, a concentration save and a death save", () => {
    const tired = { conditions: [{ name: "Exhaustion", level: 2 }] };
    for (const kind of ["save", "concentration", "death_save"] as const) expect(saveAnswer({ creature: tired, ability: "con", ruleset: "2024", kind }).bonus, kind).toBe(-4);
    expect(saveAnswer({ creature: tired, ability: "con", ruleset: "2014" }).bonus).toBe(0);
  });

  it("a concentration save reads as a Constitution save: a feature's Constitution advantage reaches it, a Dexterity one does not", () => {
    const con = { conditions: [], features: feature([{ kind: "d20_mode", test: { roll: "save", abilities: ["con"] }, mode: "advantage" }]) };
    const dex = { conditions: [], features: feature([{ kind: "d20_mode", test: { roll: "save", abilities: ["dex"] }, mode: "advantage" }]) };
    expect(saveAnswer({ creature: con, ability: "con", kind: "concentration", ruleset: "2024" }).mode).toBe("advantage");
    expect(saveAnswer({ creature: dex, ability: "con", kind: "concentration", ruleset: "2024" }).mode).toBe("normal");
  });

  it("a bonus on every save counts on a death save too, a Dexterity-only one does not", () => {
    const blessed = { conditions: [], features: feature([{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }] }]) };
    expect(saveAnswer({ creature: blessed, ability: "wis", kind: "death_save", ruleset: "2024" }).bonus).toBe(1);
  });

  it("the DM's mode and the player's pick are sources: a Restrained Dexterity save picked at advantage is straight", () => {
    const answer = saveAnswer({ creature: { conditions: [{ name: "Restrained" }] }, ability: "dex", ruleset: "2024", playerMode: "advantage" });
    expect(answer.mode).toBe("normal");
    expect(reasonLabels(answer.reasons, answer.mode)).toEqual(["Player picks advantage (advantage)", "Restrained (disadvantage)"]);
  });
});

describe("savesAgainst", () => {
  it("names the conditions a failure imposes, the damage types it deals and magic when the caller says so", () => {
    const save = { ability: "wis", dc: 14, fail: [{ dice: "2d8", type: "psychic" }, { dice: "1d6", type: null }], success: "none", conditions: [{ name: "Frightened" }] } as const;
    expect(savesAgainst({ ...save, fail: [...save.fail], conditions: [...save.conditions] }, true)).toEqual(["Frightened", "psychic", "magic"]);
    expect(savesAgainst({ ...save, fail: [...save.fail], conditions: [...save.conditions] }, undefined)).toEqual(["Frightened", "psychic"]);
  });
});

describe("resolveSave with a floor", () => {
  // Bug: a floor on the natural roll was ignored on a save, so Reliable-Talent-like effects did nothing.
  it("raises the die the total uses", () => {
    expect(resolveSave({ d20: 3, bonus: 2, dc: 12, floor: 10 })).toEqual({ total: 12, success: true });
    expect(resolveSave({ d20: 3, bonus: 2, dc: 12 })).toEqual({ total: 5, success: false });
  });
});
