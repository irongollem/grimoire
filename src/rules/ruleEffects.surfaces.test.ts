/**
 * A custom rule's level acts on the character (#911 wave 7): every surface that rolls, counts or measures a character reads
 * `member.rule_effects` through its own builder, and each test here fails when one builder forgets to hand them on.
 */
import { describe, expect, it } from "vitest";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { testRolls } from "@/test/characterRolls";
import { sheetsOf } from "@/test/playerSheets";
import { saveRollMode } from "./combat/savingThrow";
import { calculateAc } from "./armorClass";
import { d20Subject } from "./d20";
import { characterHpMax, ownHpExtras } from "./hpMax";
import { initiativeRoll } from "./initiative";
import { sheetSpeeds } from "./fight/creatureSpeed";
import { NO_CASTING, playerD20Extras, playerHpMax, playerArmorClass, type PlayerSheetRow } from "./fight/playerSheet";
import { rollPromptArgs } from "./rollPrompt";
import { askD20 } from "@/systems/dnd5e/engine/resolve";
import type { RuleEffectsRow } from "@/types/party.types";

const cold = (effects: unknown[], value: number | null = 2): RuleEffectsRow[] => [{ rule_id: "r1", label: "Cold: Frozen", value, effects }];
const DISADVANTAGE_CHECKS = { kind: "d20_mode", mode: "disadvantage", test: { roll: "check" } };
const DISADVANTAGE_SAVES = { kind: "d20_mode", mode: "disadvantage", test: { roll: "save" } };
const SLOWED = { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -10 }] };
const ARMOURED = { kind: "ac_bonus", add: [{ kind: "flat", value: 3 }] };
const EXHAUSTED_4 = { kind: "condition", name: "Exhaustion", level: 4 };

const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const memberRow = { class_choices: {}, level: 5, unspent_levels: 0, proficiency_bonus: 3, ...scores };
const NO_GEAR = { worn: [], ready: true };

describe("the sheet's rolls", () => {
  // Bug caught: the sheet showed "Frozen" but rolled a plain check, because characterRolls never gave the rule to the engine.
  it("roll a check, a save and an initiative at the disadvantage a rule's level gives", () => {
    const rolls = testRolls({ rule_effects: cold([DISADVANTAGE_CHECKS, DISADVANTAGE_SAVES]) });
    expect(rolls.check("str").mode).toBe("disadvantage");
    expect(rolls.save("con").mode).toBe("disadvantage");
    expect(rolls.initiative().mode).toBe("disadvantage");
    expect(rolls.attack().mode).toBe("normal");
  });

  // Bug caught: the prompt said "Disadvantage" and not why, so the player could not tell which rule did it.
  it("name the rule in the roll prompt", () => {
    const rolls = testRolls({ rule_effects: cold([DISADVANTAGE_CHECKS]) });
    expect(rolls.args(rolls.check("str"), 0).reasons?.join(" | ")).toContain("Cold: Frozen");
  });

  // Bug caught: a rule the DM keeps hidden still named to the player in the roll prompt.
  it("call a hidden rule by no name", () => {
    const rolls = testRolls({ rule_effects: [{ rule_id: "r1", label: null, value: null, effects: [DISADVANTAGE_CHECKS] }] });
    const reasons = rolls.args(rolls.check("str"), 0).reasons?.join(" | ");
    expect(reasons).toContain("A rule at this table");
    expect(reasons).not.toContain("Cold");
  });

  it("leave a character with no rule acting as it was", () => {
    expect(testRolls({ rule_effects: [] }).check("str").mode).toBe("normal");
  });
});

describe("the runner's rolls", () => {
  // Bug caught: the runner scored a character's save without its rules, so a frozen character rolled it straight.
  it("judge a character by its rules, in a Wild Shape form too (a rule is on the person, not on what they wear)", () => {
    for (const form of [null, { str: 18, dex: 12, con: 16 }]) {
      const extras = memberD20Extras({ ...memberRow, rule_effects: cold([DISADVANTAGE_SAVES]) }, [], form, NO_GEAR);
      expect(saveRollMode({ creature: { ...extras, conditions: [] }, ability: "con", ruleset: "2014" }).mode).toBe("disadvantage");
    }
  });
});

describe("the server's fight rolls", () => {
  const row = (rule_effects: RuleEffectsRow[]): PlayerSheetRow => ({
    id: "pm", ruleset: "2014", class_choices: {}, rule_effects, ...scores, proficiency_bonus: 2, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: 5, custom_attacks: [], spell_slots: [], resources_used: {},
  });
  const sheets = (rule_effects: RuleEffectsRow[]) => sheetsOf({ members: [row(rule_effects)], inventory: [], items: [], beasts: [], casting: NO_CASTING });

  // Bug caught: the server rolled a player's save for a fight without the rules the table's own screen applied.
  it("roll a player's save at the disadvantage its rules give", () => {
    expect(saveRollMode({ creature: { ...playerD20Extras(sheets(cold([DISADVANTAGE_SAVES])), "pm"), conditions: [] }, ability: "wis", ruleset: "2014" }).mode).toBe("disadvantage");
    expect(saveRollMode({ creature: { ...playerD20Extras(sheets([]), "pm"), conditions: [] }, ability: "wis", ruleset: "2014" }).mode).toBe("normal");
  });

  // Bug caught: the fight's armour class for a player left a rule's bonus out, so the table and the server disagreed.
  it("count a rule's armour class bonus", () => {
    expect(playerArmorClass(sheets(cold([ARMOURED])), "pm", [])).toBe(13);
    expect(playerArmorClass(sheets([]), "pm", [])).toBe(10);
  });

  // Bug caught: the hit point maximum the server clamped to ignored a rule's Exhaustion.
  it("count a rule's hit point maximum effects", () => {
    expect(playerHpMax(sheets(cold([EXHAUSTED_4])), "pm", { max_hp: 40, conditions: [] })?.max).toBe(20);
    expect(playerHpMax(sheets([]), "pm", { max_hp: 40, conditions: [] })?.max).toBe(40);
  });
});

describe("armour class", () => {
  const ac = (rule_effects: RuleEffectsRow[]) => calculateAc({ id: "m", ruleset: "2014", level: 5, unspent_levels: 0, proficiency_bonus: 3, class_choices: {}, rule_effects, ...scores }, [], [], []).total;

  // Bug caught: the sheet's armour class counted gear and features but not the rule that gives +3.
  it("counts a rule's bonus, and no rule changes nothing", () => {
    expect(ac(cold([ARMOURED]))).toBe(13);
    expect(ac([])).toBe(10);
  });
});

describe("speed", () => {
  const speed = (rule_effects: RuleEffectsRow[]) => sheetSpeeds({ member: { speed: 30, origin_grants: { species: null } }, creature: memberD20Extras({ ...memberRow, rule_effects }, [], null, NO_GEAR), ruleset: "2014" }).speeds.walk;

  // Bug caught: a frozen character walked at the full 30 feet on every sheet and tracker.
  it("is lowered by a rule's speed effect", () => {
    expect(speed(cold([SLOWED]))).toBe(20);
    expect(speed([])).toBe(30);
  });

  // Bug caught: the server worked an ally's speed without its rules.
  it("is lowered on the server's sheet as well", () => {
    const sheets = sheetsOf({ members: [{ id: "pm", ruleset: "2014", class_choices: {}, rule_effects: cold([SLOWED]), ...scores, proficiency_bonus: 2, saving_throw_proficiencies: [], wildshape_state: null, speed: 30, levels_spent: 5, custom_attacks: [], spell_slots: [], resources_used: {} }], inventory: [], items: [], beasts: [], casting: NO_CASTING });
    expect(sheetSpeeds({ member: { speed: 30, origin_grants: { species: null } }, creature: playerD20Extras(sheets, "pm"), ruleset: "2014" }).speeds.walk).toBe(20);
  });
});

describe("hit point maximum", () => {
  const max = (rule_effects: RuleEffectsRow[]) =>
    characterHpMax({ member: { max_hp: 40 }, creature: { ...ownHpExtras({ member: { ...memberRow, class_choices: {} }, levelsSpent: 5, features: [], gear: [], rules: rule_effects }), conditions: [] }, ruleset: "2014" }).max;

  // Bug caught: the fight roster seeded a character's maximum without the rule that halves it (2014 Exhaustion 4).
  it("is halved by a rule that puts the character at Exhaustion 4 (2014), and unchanged without one", () => {
    expect(max(cold([EXHAUSTED_4]))).toBe(20);
    expect(max([])).toBe(40);
  });

  // Bug caught: a rule's Exhaustion lowered the maximum but a roll was made without its disadvantage on checks.
  it("goes with the same Exhaustion's disadvantage on a check", () => {
    const creature = { ...memberD20Extras({ ...memberRow, rule_effects: cold([EXHAUSTED_4]) }, [], null, NO_GEAR), conditions: [] };
    expect(askD20(d20Subject(creature), { ruleset: "2014", test: { roll: "check", ability: "str" } }).mode).toBe("disadvantage");
  });
});

describe("initiative", () => {
  // Bug caught: the encounter panel rolled initiative without the rules (it spreads the creature's fields by name).
  it("is rolled at the disadvantage a rule gives when the creature carries its rules", () => {
    const creature = { ...memberD20Extras({ ...memberRow, rule_effects: cold([DISADVANTAGE_CHECKS]) }, [], null, NO_GEAR), conditions: [], dex_mod: 0, initiative_extra: 0 };
    expect(initiativeRoll(creature, "2014").mode).toBe("disadvantage");
  });
});

describe("the roll prompt", () => {
  it("lists the rule beside the disadvantage it causes", () => {
    const creature = { ...memberD20Extras({ ...memberRow, rule_effects: cold([DISADVANTAGE_CHECKS]) }, [], null, NO_GEAR), conditions: [] };
    const answer = askD20(d20Subject(creature), { ruleset: "2014", test: { roll: "check", ability: "str" } });
    expect(rollPromptArgs(answer, creature).reasons.join(" | ")).toContain("Cold: Frozen");
  });
});

describe("one condition from two places is one condition at its higher level", () => {
  const maxAt = (stored: number | null, ...ruled: (number | undefined)[]) =>
    characterHpMax({
      member: { max_hp: 40 },
      creature: {
        conditions: stored === null ? [] : [{ name: "Exhaustion", level: stored } as never],
        rules: ruled.map((level, i) => ({ effect: { kind: "condition", name: "Exhaustion", ...(level === undefined ? {} : { level }) }, source: { kind: "rule", id: `r${i}`, label: "Cold" } })),
      },
      ruleset: "2014",
    }).max;

  // Bug: a rule's Exhaustion 4 ignored because the character already had a lower level stored, so the maximum was not halved.
  it("a rule raises a lower stored level", () => {
    expect([maxAt(1), maxAt(1, 4), maxAt(4, 1)]).toEqual([40, 20, 20]);
  });

  // Bug: the last rule in the list deciding, so a lower level undid a higher one.
  it("the highest of several rules stands, in any order", () => {
    expect([maxAt(null, 4, 1), maxAt(null, 1, 4)]).toEqual([20, 20]);
  });

  // Bug: a condition given with no level (its first) shutting out a higher level that came after it.
  it("a condition given with no level is its first level", () => {
    expect([maxAt(null, undefined, 4), maxAt(null, 4, undefined), maxAt(null, undefined)]).toEqual([20, 20, 40]);
  });
});
