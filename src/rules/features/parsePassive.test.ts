import { describe, expect, it } from "vitest";
import { PASSIVE_EFFECT_KINDS, type PassiveEffect } from "../../systems/dnd5e/engine/effects.types.ts";
import { parseMechanics } from "./mechanics.ts";

/** One valid effect of every kind, so adding a kind to the vocabulary without a parser case fails the round trip below. */
const SAMPLES: Record<(typeof PASSIVE_EFFECT_KINDS)[number], PassiveEffect> = {
  d20_mode: { kind: "d20_mode", mode: "advantage", test: { roll: "save", abilities: ["wis"], against: ["frightened"] }, when: { toggle: "raging" } },
  d20_bonus: { kind: "d20_bonus", test: { roll: "check", unproficient_only: true, skills: ["stealth"] }, add: [{ kind: "proficiency", multiplier: 0.5 }, { kind: "flat", value: 1 }], dice: "1d4", side: "by" },
  d20_floor: { kind: "d20_floor", test: { roll: "check", skills: ["stealth"] }, min_die: 10 },
  armor_restriction: { kind: "armor_restriction", forbids: ["light", "medium", "heavy"] },
  ac_base: { kind: "ac_base", label: "Unarmored Defense", base: 10, add: [{ kind: "ability", ability: "dex" }, { kind: "ability", ability: "con" }], allows_shield: true, when: { armor: "none" } },
  ac_bonus: { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] },
  ac_floor: { kind: "ac_floor", value: 13 },
  speed: { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] },
  armor_speed_exempt: { kind: "armor_speed_exempt" },
  size: { kind: "size", purpose: "carry", steps: 1 },
  sense: { kind: "sense", sense: "devils_sight", feet: 120 },
  defense: { kind: "defense", level: "resistance", damage_types: ["fire", "cold"] },
  condition_immunity: { kind: "condition_immunity", conditions: ["Poisoned"] },
  hp_max_multiply: { kind: "hp_max_multiply", factor: 0.5 },
  ability_score: { kind: "ability_score", ability: "str", op: "add", value: 2, max: 22 },
  hp_max: { kind: "hp_max", add: [{ kind: "level", of: "class", per: 2 }] },
  attacks_per_action: { kind: "attacks_per_action", count: { "5": 2, "11": 3 }, only: "pact_weapon" },
  crit_range: { kind: "crit_range", from: 19, with: ["weapon", "unarmed"] },
  offhand_damage: { kind: "offhand_damage" },
  condition: { kind: "condition", name: "Exhaustion", level: 1 },
  prompt_save: {
    kind: "prompt_save",
    trigger: "turn_start",
    ability: "con",
    dc: [{ kind: "flat", value: 8 }, { kind: "proficiency" }, { kind: "ability", ability: "con" }],
    on_fail: [{ kind: "condition", name: "Poisoned" }, { kind: "note", text: "Burns" }],
  },
  unlocks: { kind: "unlocks", system: "disguise" },
  note: { kind: "note", text: "Speaks with beasts", side: "against" },
  auto_crit_against: { kind: "auto_crit_against", within_feet: 5, side: "against" },
};

describe("mechanics.passive", () => {
  // Bug: a kind the parser forgot was silently lost on save, or the whole list rejected.
  it.each(PASSIVE_EFFECT_KINDS)("keeps a valid %s effect exactly as written", (kind) => {
    const { mechanics, errors } = parseMechanics({ passive: [SAMPLES[kind]] });
    expect(errors).toEqual([]);
    expect(mechanics.passive).toEqual([SAMPLES[kind]]);
  });

  // Bug: a row written by a newer app, with a kind this one lacks, threw and hid the feature's other effects.
  it("reads `skill_only` on a check and refuses anything but true", () => {
    const read = (skill_only: unknown) =>
      parseMechanics({ passive: [{ kind: "d20_bonus", test: { roll: "check", skill_only }, add: [{ kind: "proficiency" }] }] });
    expect(read(true).mechanics.passive?.[0]).toMatchObject({ test: { roll: "check", skill_only: true } });
    const bad = read(false);
    expect(bad.mechanics.passive).toBeUndefined();
    expect(bad.errors.join()).toContain("skill_only");
  });

  // Bug: a `when` with a Strength limit or the light-or-none armor was dropped on save, so a dwarf's armor exemption could never be written.
  it("keeps `strength_below` and `light_or_none` in a `when`, and refuses a limit that is not a whole number above 0", () => {
    const read = (when: unknown) => parseMechanics({ passive: [{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: -10 }], when }] });
    expect(read({ strength_below: 13, armor: "light_or_none" }).mechanics.passive?.[0]).toMatchObject({ when: { strength_below: 13, armor: "light_or_none" } });
    for (const bad of [0, -3, 1.5, "13"]) {
      expect(read({ strength_below: bad }).mechanics.passive).toBeUndefined();
      expect(read({ strength_below: bad }).errors.join()).toContain("strength_below");
    }
  });

  it("drops an unknown kind and reports it, keeping the valid ones around it", () => {
    const parse = () => parseMechanics({ passive: [SAMPLES.ac_bonus, { kind: "levitate", height: 5 }, SAMPLES.size] });
    expect(parse).not.toThrow();
    const { mechanics, errors } = parse();
    expect(mechanics.passive).toEqual([SAMPLES.ac_bonus, SAMPLES.size]);
    expect(errors).toEqual(["passive[1].kind: unknown kind 'levitate'"]);
  });

  it("leaves `passive` off when nothing in it is valid, and reports a non-list", () => {
    expect("passive" in parseMechanics({ passive: [{ kind: "levitate" }] }).mechanics).toBe(false);
    expect(parseMechanics({ passive: "advantage" }).errors).toEqual(["passive: expected a list"]);
  });

  // Bug caught: "any" (some body armour is worn: Defense) refused as an unknown armour, so the effect was dropped on load and Defense gave nothing.
  it("accepts `when.armor: any`", () => {
    const effect = { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { armor: "any" } };
    const parsed = parseMechanics({ passive: [effect] });
    expect(parsed.errors).toEqual([]);
    expect(parsed.mechanics.passive).toEqual([effect]);
  });

  // Bug: an effect with a missing or wrong field was accepted, then crashed or no-oped in a resolver.
  it.each([
    [{ kind: "speed", mode: "walk", op: "add", value: [] }, "value"],
    [{ kind: "speed", mode: "teleport", op: "add", value: [{ kind: "flat", value: 1 }] }, "mode"],
    [{ kind: "sense", sense: "x-ray", feet: 30 }, "sense"],
    [{ kind: "d20_mode", mode: "maybe", test: { roll: "any" } }, "mode"],
    [{ kind: "d20_mode", mode: "advantage" }, "test"],
    [{ kind: "d20_mode", mode: "advantage", test: { roll: "luck" } }, "roll"],
    [{ kind: "d20_bonus", test: { roll: "any" }, add: [{ kind: "ability", ability: "luck" }] }, "ability"],
    [{ kind: "hp_max", add: "lots" }, "add"],
    [{ kind: "hp_max_multiply", factor: 0 }, "factor"],
    [{ kind: "ability_score", ability: "luck", op: "add", value: 2 }, "ability"],
    [{ kind: "ability_score", ability: "con", op: "set", value: 19 }, "op"],
    [{ kind: "ability_score", ability: "con", op: "at_least", value: 31 }, "value"],
    [{ kind: "ability_score", ability: "con", op: "at_least", value: 19, max: 20 }, "max"],
    [{ kind: "ability_score", ability: "str", op: "add", value: 2, max: 0 }, "max"],
    [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { armor: "plate" } }, "armor"],
    [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], side: "sideways" }, "side"],
    [{ kind: "ac_base", label: "x", base: 10, add: [] }, "allows_shield"],
    [{ kind: "armor_restriction", forbids: ["plate"] }, "forbids"],
    [{ kind: "armor_restriction", forbids: [] }, "forbids"],
    [{ kind: "unlocks", system: "flight" }, "system"],
    [{ kind: "attacks_per_action", count: 2 }, "count"],
    [{ kind: "crit_range", from: 19, with: ["club"] }, "with"],
    [{ kind: "crit_range", from: 19, with: [] }, "with"],
    [{ kind: "d20_bonus", test: { roll: "check", skills: ["luck"] }, add: [{ kind: "flat", value: 1 }] }, "skills"],
  ])("rejects %j", (effect, field) => {
    const { mechanics, errors } = parseMechanics({ passive: [effect] });
    expect(mechanics.passive).toBeUndefined();
    expect(errors.join()).toContain(field);
  });

  it("accepts as_walk without an amount, and a proficiency amount with no multiplier", () => {
    expect(parseMechanics({ passive: [{ kind: "speed", mode: "fly", op: "as_walk", value: [] }] }).errors).toEqual([]);
    expect(parseMechanics({ passive: [{ kind: "ac_bonus", add: [{ kind: "proficiency" }] }] }).mechanics.passive).toEqual([{ kind: "ac_bonus", add: [{ kind: "proficiency" }] }]);
  });

  // Bug: a bad entry inside a prompted save's failure list lost the save, or let a bad effect through.
  it("reads a prompted save's failure list like any other list, dropping what it cannot read", () => {
    const { mechanics, errors } = parseMechanics({ passive: [{ ...SAMPLES.prompt_save, on_fail: [{ kind: "levitate" }, { kind: "note", text: "ok" }] }] });
    expect(errors).toEqual(["passive[0].on_fail[0].kind: unknown kind 'levitate'"]);
    expect(mechanics.passive?.[0]).toMatchObject({ kind: "prompt_save", on_fail: [{ kind: "note", text: "ok" }] });
  });

  it("keeps a by-level table's levels and reports one that is not a level", () => {
    const { mechanics, errors } = parseMechanics({ passive: [{ kind: "attacks_per_action", count: { "5": 2, "99": 3 } }] });
    expect(mechanics.passive).toEqual([{ kind: "attacks_per_action", count: { "5": 2 } }]);
    expect(errors.join()).toContain("99");
  });
});

describe("prompt_save failure list", () => {
  // Bug: a prompted save whose every failure effect was unreadable loaded as a save with no consequence.
  it("drops a prompted save whose failure effects are all unreadable, and keeps one that has none by design", () => {
    const bad = parseMechanics({ passive: [{ ...SAMPLES.prompt_save, on_fail: [{ kind: "levitate" }] }] });
    expect(bad.mechanics.passive).toBeUndefined();
    expect(bad.errors.join()).toContain("on_fail");
    expect(parseMechanics({ passive: [{ ...SAMPLES.prompt_save, on_fail: [] }] }).mechanics.passive?.[0]).toMatchObject({ kind: "prompt_save", on_fail: [] });
  });
});

describe("defense and condition_immunity vocabulary (#911 wave 6)", () => {
  const parse = (effect: unknown) => parseMechanics({ passive: [effect] });
  const defense = (over: Record<string, unknown>) => ({ kind: "defense", level: "resistance", damage_types: ["fire"], ...over });

  // Bug caught: `unless` and `except` were dropped on read, so a "nonmagical" or "all but psychic" resistance loaded as a plain one.
  it("reads `unless` and `except`, and keeps them", () => {
    const nonmagical = defense({ damage_types: ["bludgeoning", "piercing", "slashing"], unless: ["magical", "silvered"] });
    const allButPsychic = defense({ damage_types: ["all"], except: ["psychic"] });
    for (const effect of [nonmagical, allButPsychic]) {
      const parsed = parse(effect);
      expect(parsed.errors).toEqual([]);
      expect(parsed.mechanics.passive).toEqual([effect]);
    }
  });

  // Bug caught: free text was accepted as a damage type ("nonmagical", "Fire "), so the effect loaded and matched nothing at the table.
  it.each([
    ["an unknown damage type", defense({ damage_types: ["nonmagical"] }), "damage_types"],
    ["an unknown bypass", defense({ unless: ["blessed"] }), "unless"],
    ["`except` without all", defense({ except: ["psychic"] }), "except"],
    ["an unknown excepted type", defense({ damage_types: ["all"], except: ["sonic"] }), "except"],
    ["all beside another type", defense({ damage_types: ["all", "fire"] }), "all"],
    ["an empty `unless`", defense({ unless: [] }), "unless"],
    ["an unknown condition", { kind: "condition_immunity", conditions: ["Dazed"] }, "conditions"],
    ["a condition spelled in lower case", { kind: "condition_immunity", conditions: ["frightened"] }, "conditions"],
  ])("refuses %s", (_what, effect, field) => {
    const parsed = parse(effect);
    expect(parsed.mechanics.passive).toBeUndefined();
    expect(parsed.errors.join()).toContain(field);
  });
});
