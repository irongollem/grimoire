import { describe, expect, it } from "vitest";
import type { AppliedCondition } from "../../../types/condition.types.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import type { RollMode } from "../dice/rollMode.ts";
import type { AbilityKey, D20Roll } from "./effects.types.ts";
import { boonAc, SPELL_EFFECT_CONDITIONS } from "./conditionEffects.ts";
import { resolveAc, resolveAutoCrit, resolveD20, resolveHpMax, resolveSpeed, speedIsStopped } from "./resolve.ts";
import type { EngineSubject } from "./subject.types.ts";

/**
 * The condition table held to the SRD, written out by hand: each condition, the roll it touches, the edition. These tables
 * are the expected values (SRD 5.1 "Conditions" and Appendix A for 2014, SRD 5.2 "Conditions" for 2024); they are not a copy
 * of any code, so a wrong row in `conditionEffects.ts` fails here and nowhere else decides what the rules say.
 */

const creature = (conditions: AppliedCondition[]): EngineSubject => ({
  level: 5,
  proficiencyBonus: 3,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  conditions,
  features: [],
  armor: "none",
  shield: null,
  toggles: [],
  speeds: { walk: 30 },
  senses: {},
  size: "medium",
});

const ABILITIES: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];
const ALL_NAMES = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Hidden", "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious", "Cursed"];
const modeOf = (conditions: AppliedCondition[], ruleset: RulesetKey, test: D20Roll, target?: AppliedCondition[]): RollMode =>
  resolveD20(creature(conditions), { ruleset, test, ...(target === undefined ? {} : { target: creature(target) }) }).value.mode;
const by = (names: string[], mode: RollMode, otherwise: RollMode = "normal"): Record<string, RollMode> => Object.fromEntries(ALL_NAMES.map((n) => [n, names.includes(n) ? mode : otherwise]));

for (const ruleset of ["2014", "2024"] as const) {
  describe(`${ruleset}: what a condition on the roller does to its own d20`, () => {
    // Bug caught: a condition added to the table with the wrong rolls, or left out of it.
    it("attack rolls: disadvantage from Blinded, Frightened, Poisoned, Prone, Restrained; advantage from Invisible and Hidden", () => {
      const expected: Record<string, RollMode> = { ...by(["Blinded", "Frightened", "Poisoned", "Prone", "Restrained"], "disadvantage"), Invisible: "advantage", Hidden: "advantage" };
      for (const name of ALL_NAMES) expect(modeOf([{ name }], ruleset, { roll: "attack", delivery: "melee", within_five_feet: true }), name).toBe(expected[name]);
    });

    it("ability checks: disadvantage from Frightened and Poisoned only", () => {
      const expected = by(["Frightened", "Poisoned"], "disadvantage");
      for (const name of ALL_NAMES) for (const ability of ABILITIES) expect(modeOf([{ name }], ruleset, { roll: "check", ability }), `${name} ${ability}`).toBe(expected[name]);
    });

    it("saving throws: disadvantage from Restrained on a Dexterity save only", () => {
      for (const ability of ABILITIES) expect(modeOf([{ name: "Restrained" }], ruleset, { roll: "save", ability }), ability).toBe(ability === "dex" ? "disadvantage" : "normal");
      for (const name of ALL_NAMES.filter((n) => n !== "Restrained")) for (const ability of ABILITIES) expect(modeOf([{ name }], ruleset, { roll: "save", ability }), `${name} ${ability}`).toBe("normal");
    });

    it("a concentration save is a Constitution save, a death save a save with no ability, and neither is hurt by Restrained", () => {
      expect(modeOf([{ name: "Restrained" }], ruleset, { roll: "concentration" })).toBe("normal");
      expect(modeOf([{ name: "Restrained" }], ruleset, { roll: "death_save" })).toBe("normal");
    });
  });

  describe(`${ruleset}: what a condition on the target does to an attack against it`, () => {
    it("advantage against Blinded, Paralyzed, Petrified, Restrained, Stunned and Unconscious; disadvantage against Invisible and Hidden", () => {
      const expected: Record<string, RollMode> = { ...by(["Blinded", "Paralyzed", "Petrified", "Restrained", "Stunned", "Unconscious"], "advantage"), Invisible: "disadvantage", Hidden: "disadvantage", Prone: "normal" };
      for (const name of ALL_NAMES.filter((n) => n !== "Prone")) {
        for (const within of [true, false]) expect(modeOf([], ruleset, { roll: "attack", delivery: "melee", within_five_feet: within }, [{ name }]), `${name} ${within}`).toBe(expected[name]);
      }
    });

    // SRD Prone: "an attack roll against the creature has advantage if the attacker is within 5 feet. Otherwise, the attack roll has disadvantage."
    it("Prone is advantage from within 5 feet and disadvantage from farther", () => {
      expect(modeOf([], ruleset, { roll: "attack", within_five_feet: true }, [{ name: "Prone" }])).toBe("advantage");
      expect(modeOf([], ruleset, { roll: "attack", within_five_feet: false }, [{ name: "Prone" }])).toBe("disadvantage");
    });

    it("a hit from within 5 feet is a critical hit on Paralyzed and Unconscious, and on nothing else", () => {
      for (const name of ALL_NAMES) {
        const crit = (within: boolean) => resolveAutoCrit(creature([]), { ruleset, test: { roll: "attack", within_five_feet: within }, target: creature([{ name }]) }).value;
        expect(crit(true), name).toBe(name === "Paralyzed" || name === "Unconscious");
        expect(crit(false), name).toBe(false);
      }
    });
  });
}

describe("Exhaustion", () => {
  // PHB 2014 Appendix A "Exhaustion": 1 disadvantage on ability checks; 3 disadvantage on attack rolls and saving throws.
  it("2014: level 1 is disadvantage on checks, level 3 adds attacks and saves, and it never subtracts", () => {
    for (const level of [0, 1, 2, 3, 4, 5, 6]) {
      const c = [{ name: "Exhaustion", level }];
      expect(modeOf(c, "2014", { roll: "check", ability: "str" }), `check ${level}`).toBe(level >= 1 ? "disadvantage" : "normal");
      expect(modeOf(c, "2014", { roll: "attack" }), `attack ${level}`).toBe(level >= 3 ? "disadvantage" : "normal");
      expect(modeOf(c, "2014", { roll: "save", ability: "con" }), `save ${level}`).toBe(level >= 3 ? "disadvantage" : "normal");
      expect(modeOf(c, "2014", { roll: "concentration" }), `concentration ${level}`).toBe(level >= 3 ? "disadvantage" : "normal");
      expect(modeOf(c, "2014", { roll: "death_save" }), `death ${level}`).toBe(level >= 3 ? "disadvantage" : "normal");
      expect(resolveD20(creature(c), { ruleset: "2014", test: { roll: "attack" } }).value.bonus + 0).toBe(0);
    }
  });

  // SRD 5.2 "Exhaustion": "When you make a D20 Test, the roll is reduced by 2 times your Exhaustion level."
  it("2024: -2 per level on every d20 Test and never advantage or disadvantage", () => {
    const tests: D20Roll[] = [{ roll: "attack" }, { roll: "check", ability: "str" }, { roll: "save", ability: "wis" }, { roll: "initiative" }, { roll: "concentration" }, { roll: "death_save" }];
    for (const level of [1, 2, 3, 4, 5, 6]) {
      for (const test of tests) {
        const { mode, bonus } = resolveD20(creature([{ name: "Exhaustion", level }]), { ruleset: "2024", test }).value;
        expect(bonus, `${level} ${test.roll}`).toBe(-2 * level);
        expect(mode).toBe("normal");
      }
    }
  });
});

describe("Speed", () => {
  // SRD 5.1: Grappled, Restrained ("speed becomes 0"), Paralyzed, Petrified, Stunned, Unconscious ("can't move"); SRD 5.2 drops Stunned.
  const STOPS: Record<RulesetKey, string[]> = {
    "2014": ["Grappled", "Paralyzed", "Petrified", "Restrained", "Stunned", "Unconscious"],
    "2024": ["Grappled", "Paralyzed", "Petrified", "Restrained", "Unconscious"],
  };
  for (const ruleset of ["2014", "2024"] as const) {
    it(`${ruleset}: the conditions that stop movement are exactly the SRD's`, () => {
      for (const name of ALL_NAMES) {
        const stopped = STOPS[ruleset].includes(name);
        expect(speedIsStopped(creature([{ name }]), { ruleset }).value, name).toBe(stopped);
        expect(resolveSpeed(creature([{ name }]), { ruleset }).value, name).toBe(stopped ? 0 : 30);
      }
    });
  }

  // PHB 2014 Appendix A: level 2 halves the speed, level 5 sets it to 0. SRD 5.2: -5 feet per level.
  // Bug: Exhaustion 4 left the maximum whole, or halved it in 2024, where level 4 is only a -8 on d20 Tests.
  it("2014 Exhaustion halves the hit point maximum from 4 on; 2024 never does", () => {
    const at = (ruleset: RulesetKey, level: number) => resolveHpMax(creature([{ name: "Exhaustion", level }]), { ruleset }, 40).value;
    expect([1, 2, 3, 4, 5, 6].map((l) => at("2014", l))).toEqual([40, 40, 40, 20, 20, 20]);
    expect([4, 5, 6].map((l) => at("2024", l))).toEqual([40, 40, 40]);
  });

  it("2014 Exhaustion halves the speed at 2 and stops it at 5; 2024 takes 5 feet per level and never stops it by itself", () => {
    const at = (ruleset: RulesetKey, level: number) => resolveSpeed(creature([{ name: "Exhaustion", level }]), { ruleset }).value;
    expect([1, 2, 3, 4, 5, 6].map((l) => at("2014", l))).toEqual([30, 15, 15, 15, 0, 0]);
    expect([1, 2, 3, 4, 5, 6].map((l) => at("2024", l))).toEqual([25, 20, 15, 10, 5, 0]);
    expect([1, 2, 3, 4, 5, 6].map((l) => speedIsStopped(creature([{ name: "Exhaustion", level: l }]), { ruleset: "2024" }).value)).toEqual([false, false, false, false, false, false]);
    expect([4, 5, 6].map((l) => speedIsStopped(creature([{ name: "Exhaustion", level: l }]), { ruleset: "2014" }).value)).toEqual([false, true, true]);
  });
});

describe("the table's own shape", () => {
  it("ignores a condition it has no entry for", () => {
    expect(resolveD20(creature([{ name: "Cursed" }]), { ruleset: "2024", test: { roll: "attack" } }).reasons).toEqual([]);
  });

  // Bug caught: sources counted instead of cancelled, so a Poisoned Invisible attacker rolled at disadvantage.
  it("advantage and disadvantage from different conditions cancel to a straight roll", () => {
    expect(modeOf([{ name: "Poisoned" }, { name: "Invisible" }], "2024", { roll: "attack" })).toBe("normal");
  });
});

describe("AC from a condition record", () => {
  const dex14 = (conditions: AppliedCondition[], over: Partial<EngineSubject> = {}): EngineSubject => ({ ...creature(conditions), abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 }, ...over });

  // SRD "Mage Armor": base AC 13 + Dex while not wearing armor. Bug caught: the spell worked out in the AC code by a stored formula string, so a condition named Mage Armor did nothing.
  for (const ruleset of ["2014", "2024"] as const) {
    it(`${ruleset}: Mage Armor is 13 + Dex unarmored, keeps a shield, and gives way to armor`, () => {
      const mage = [{ name: "Mage Armor" }];
      expect(resolveAc(dex14(mage), { ruleset }).value).toBe(15);
      expect(resolveAc(dex14(mage, { shield: { label: "Shield", bonus: 2 } }), { ruleset }).value).toBe(17);
      expect(resolveAc(dex14(mage, { armor: "heavy", wornArmor: { label: "Plate", base: 18, dexCap: "none" } }), { ruleset }).value).toBe(18);
      expect(resolveAc(dex14(mage, { armor: "light", wornArmor: { label: "Leather", base: 11, dexCap: null } }), { ruleset }).value).toBe(13);
    });
  }

  it("names Mage Armor as the base that won", () => {
    const result = resolveAc(dex14([{ name: "Mage Armor" }]), { ruleset: "2014" });
    expect(result.parts).toEqual([{ label: "Mage Armor", value: 13 }, { label: "Dexterity", value: 2 }]);
    expect(SPELL_EFFECT_CONDITIONS).toEqual(["Mage Armor"]);
  });

  // PHB "Shield of Faith": +2 AC. Bug caught: the boon read only by the fight, so the sheet showed the AC without it.
  it("a boon's `grants.ac` is an ac_bonus labelled with its spell, once however it is collected", () => {
    const shielded = [{ name: "Shield of Faith", grants: { ac: 2 } }];
    const result = resolveAc(dex14(shielded), { ruleset: "2014" });
    expect(result.value).toBe(14);
    expect(result.parts.at(-1)).toEqual({ label: "Shield of Faith", value: 2 });
    expect(resolveAc(dex14([{ name: "Bless", grants: { attack: "1d4" } }]), { ruleset: "2014" }).value).toBe(12);
    expect(boonAc({ grants: { ac: 2 } })).toBe(2);
    expect(boonAc({})).toBe(0);
  });
});
