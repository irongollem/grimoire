import { describe, expect, it } from "vitest";
import { concentrationBreaksOn, concentrationDc, resolveConcentration } from "./concentration.ts";

describe("concentrationDc", () => {
  // PHB 2014 "Concentration": DC 10 or half the damage, whichever is higher; 2024 PHB adds a cap of 30
  it.each([
    [9, "2014", 10],
    [21, "2014", 10],
    [22, "2014", 11],
    [70, "2014", 35],
    [70, "2024", 30],
  ] as const)("%i damage under %s is DC %i", (dmg, rs, dc) => expect(concentrationDc(dmg, rs)).toBe(dc));
});

describe("resolveConcentration", () => {
  it("maintains on meeting the DC", () => {
    expect(resolveConcentration({ damage: 20, d20: 5, conSaveBonus: 5, ruleset: "2014" })).toEqual({ dc: 10, total: 10, maintained: true });
  });
  it("loses below the DC", () => {
    expect(resolveConcentration({ damage: 30, d20: 5, conSaveBonus: 5, ruleset: "2014" }).maintained).toBe(false);
  });
  it("penalty counts", () => {
    expect(resolveConcentration({ damage: 10, d20: 10, conSaveBonus: 2, ruleset: "2024", d20Bonus: -4 }).maintained).toBe(false);
  });
});

describe("concentrationBreaksOn", () => {
  // PHB 2014 "Concentration": incapacitated (or killed) ends it; Paralyzed, Petrified, Stunned, Unconscious all include Incapacitated
  it.each([
    [[{ name: "Incapacitated" }], true],
    [[{ name: "Unconscious" }], true],
    [[{ name: "Paralyzed" }], true],
    [[{ name: "Petrified" }], true],
    [[{ name: "Stunned" }], true],
    [[{ name: "Prone" }, { name: "Poisoned" }], false],
    [[], false],
  ])("%j", (c, e) => expect(concentrationBreaksOn(c)).toBe(e));
});
