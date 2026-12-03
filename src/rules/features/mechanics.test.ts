import { describe, expect, it } from "vitest";
import { parseFeatAbilityIncrease, parseFeatPrerequisites, parseMechanics } from "./mechanics";
import type { FeatureMechanics } from "./mechanics.types";

const rage: FeatureMechanics = {
  activation: "bonus_action",
  uses: {
    key: "rage",
    label: "Rage",
    recharge: "long",
    short_rest_regain: 1,
    pool: false,
    amount: { kind: "unlimited_from", level: 20, below: { kind: "by_level", values: { "1": 2, "3": 3 } } },
  },
  scaling: { label: "Rage Damage", values: { "1": "+2", "9": "+3" } },
  toggle: { key: "raging", label: "Raging", spends: { key: "rage_uses", amount: 1 }, ends_on: "long_rest" },
  riders: [
    {
      label: "Rage",
      dice: { kind: "scaling" },
      applies_to: "melee_strength",
      once_per_turn: false,
      requires_toggle: "raging",
    },
  ],
  spends: { key: "bardic_inspiration", amount: 1 },
  actions: [{ name: "Dash", activation: "bonus_action", spends: { key: "ki_points", amount: 2 } }],
  choices: [
    {
      key: "invocations",
      label: "Invocations",
      pick: { kind: "option", set: "eldritch_invocation" },
      count: { kind: "known", values: { "2": 2, "5": 3 } },
      replace_on_level_up: true,
    },
    {
      key: "expertise",
      label: "Expertise",
      pick: { kind: "expertise", thieves_tools: true },
      count: { kind: "per_grant", amount: 2 },
      replace_on_level_up: false,
    },
  ],
  replaces: "fighting_style",
};

describe("parseMechanics", () => {
  it("empty, null and undefined give empty mechanics", () => {
    expect(parseMechanics({})).toEqual({ mechanics: {}, errors: [] });
    expect(parseMechanics(null)).toEqual({ mechanics: {}, errors: [] });
    expect(parseMechanics(undefined)).toEqual({ mechanics: {}, errors: [] });
  });
  it("junk never throws", () => {
    expect(parseMechanics("x").errors).toHaveLength(1);
    expect(parseMechanics([]).errors).toHaveLength(1);
    expect(parseMechanics({ uses: 5, riders: "x", choices: 3, actions: {}, toggle: [] }).mechanics).toEqual({});
  });
  it("round-trips a full valid feature unchanged", () => {
    const parsed = parseMechanics(JSON.parse(JSON.stringify(rage)));
    expect(parsed.errors).toEqual([]);
    expect(parsed.mechanics).toEqual(rage);
  });
  it("2024 rage regain, Bardic recharge_from and Lay on Hands pool validate", () => {
    const { mechanics, errors } = parseMechanics({
      uses: {
        key: "bardic_inspiration",
        label: "Bardic Inspiration",
        recharge: "long",
        recharge_from: { level: 5, recharge: "short" },
        pool: false,
        amount: { kind: "ability_mod", ability: "cha", min: 1 },
      },
    });
    expect(errors).toEqual([]);
    expect(mechanics.uses?.recharge_from).toEqual({ level: 5, recharge: "short" });
    expect(parseMechanics({ uses: { key: "lay_on_hands", label: "LoH", recharge: "long", pool: true, amount: { kind: "class_level", multiplier: 5 } } }).errors).toEqual([]);
  });
  it("drops an unknown amount kind with a path", () => {
    const { mechanics, errors } = parseMechanics({
      uses: { key: "a", label: "A", recharge: "long", pool: false, amount: { kind: "foo" } },
    });
    expect(mechanics.uses).toBeUndefined();
    expect(errors).toContain("uses.amount: unknown kind 'foo'");
  });
  it("keeps valid parts when another is invalid", () => {
    const { mechanics, errors } = parseMechanics({ activation: "action", scaling: { label: "", values: {} } });
    expect(mechanics).toEqual({ activation: "action" });
    expect(errors.length).toBeGreaterThan(0);
  });
  it("rejects unknown enum members", () => {
    expect(parseMechanics({ activation: "swift" }).errors[0]).toMatch(/activation/);
    const uses = { key: "a", label: "A", recharge: "weekly", pool: false, amount: { kind: "fixed", value: 1 } };
    expect(parseMechanics({ uses }).errors[0]).toMatch(/recharge/);
    const rider = { label: "x", dice: { kind: "scaling" }, applies_to: "tail", once_per_turn: false };
    expect(parseMechanics({ riders: [rider] }).errors[0]).toMatch(/applies_to/);
    const choice = { key: "a", label: "A", replace_on_level_up: false, count: { kind: "per_grant", amount: 1 }, pick: { kind: "option", set: "nope" } };
    expect(parseMechanics({ choices: [choice] }).errors[0]).toMatch(/option set/);
  });
  it("by-level keys must be integer levels 1-20", () => {
    const bad = parseMechanics({ scaling: { label: "S", values: { "0": "a", "21": "b", "03": "c", x: "d", "2": "ok" } } });
    expect(bad.mechanics.scaling?.values).toEqual({ "2": "ok" });
    expect(bad.errors).toHaveLength(4);
  });
  it("by-level values must have the right type", () => {
    const { mechanics, errors } = parseMechanics({
      uses: { key: "a", label: "A", recharge: "long", pool: false, amount: { kind: "by_level", values: { "1": -1, "2": 1.5, "3": 2 } } },
    });
    expect(mechanics.uses?.amount).toEqual({ kind: "by_level", values: { "3": 2 } });
    expect(errors).toHaveLength(2);
  });
  it("keys must match the pattern", () => {
    const uses = { key: "Rage!", label: "A", recharge: "long", pool: false, amount: { kind: "fixed", value: 1 } };
    expect(parseMechanics({ uses }).mechanics.uses).toBeUndefined();
    expect(parseMechanics({ toggle: { key: "1a", label: "T", ends_on: "long_rest" } }).mechanics.toggle).toBeUndefined();
  });
  it("dice expressions must parse", () => {
    const fixed = (expression: string) => ({
      riders: [{ label: "x", dice: { kind: "fixed", expression }, applies_to: "weapon", once_per_turn: false }],
    });
    expect(parseMechanics(fixed("1d6+2")).errors).toEqual([]);
    expect(parseMechanics(fixed("banana")).mechanics.riders).toBeUndefined();
    const slot = { kind: "slot", base: "2d8", base_level: 1, per_level: "nope", max_dice: 5 };
    expect(parseMechanics({ riders: [{ label: "x", dice: slot, applies_to: "weapon", once_per_turn: false }] }).errors[0]).toMatch(/per_level/);
  });
  it("2014 Divine Smite slot rider validates", () => {
    const slot = { kind: "slot", base: "2d8", base_level: 1, per_level: "1d8", max_dice: 5 };
    const r = parseMechanics({ riders: [{ label: "Divine Smite", dice: slot, applies_to: "melee_weapon", once_per_turn: false, cost: { kind: "spell_slot" } }] });
    expect(r.errors).toEqual([]);
    expect(r.mechanics.riders).toHaveLength(1);
  });
  it("requires_toggle may name another feature's toggle, but must name one", () => {
    const rider = { label: "Hellish Aspect", dice: { kind: "fixed", expression: "1d6" }, applies_to: "weapon", once_per_turn: true, requires_toggle: "rage" };
    const parsed = parseMechanics({ riders: [rider] });
    expect(parsed.errors).toEqual([]);
    expect(parsed.mechanics.riders?.[0].requires_toggle).toBe("rage");
    expect(parseMechanics({ riders: [{ ...rider, requires_toggle: "" }] }).mechanics.riders).toBeUndefined();
  });
  it("per_grant amount must be at least 1", () => {
    const choice = (amount: number) => ({
      choices: [{ key: "a", label: "A", replace_on_level_up: false, pick: { kind: "asi_or_feat" }, count: { kind: "per_grant", amount } }],
    });
    expect(parseMechanics(choice(1)).errors).toEqual([]);
    expect(parseMechanics(choice(0)).mechanics.choices).toBeUndefined();
  });
  it("a custom pick needs a non-empty option", () => {
    const choice = (options: unknown) => ({
      choices: [{ key: "a", label: "A", replace_on_level_up: false, count: { kind: "per_grant", amount: 1 }, pick: { kind: "custom", options } }],
    });
    expect(parseMechanics(choice(["Wing"])).errors).toEqual([]);
    expect(parseMechanics(choice([])).mechanics.choices).toBeUndefined();
    expect(parseMechanics(choice(["", "  "])).mechanics.choices).toBeUndefined();
    expect(parseMechanics(choice(["", "Wing"])).mechanics.choices?.[0].pick).toEqual({ kind: "custom", options: ["Wing"] });
  });
  it("unlimited_from.below cannot itself be unlimited_from", () => {
    const inner = { kind: "unlimited_from", level: 10, below: { kind: "fixed", value: 1 } };
    const uses = { key: "a", label: "A", recharge: "long", pool: false, amount: { kind: "unlimited_from", level: 20, below: inner } };
    const r = parseMechanics({ uses });
    expect(r.mechanics.uses).toBeUndefined();
    expect(r.errors[0]).toMatch(/uses\.amount\.below/);
  });
  it("feat pick categories are checked", () => {
    const choice = { key: "a", label: "A", replace_on_level_up: false, count: { kind: "per_grant", amount: 1 }, pick: { kind: "feat", categories: ["origin", "bogus"] } };
    const r = parseMechanics({ choices: [choice] });
    expect(r.mechanics.choices?.[0].pick).toEqual({ kind: "feat", categories: ["origin"] });
    expect(r.errors).toHaveLength(1);
  });
});

describe("parseMechanics rejects what the roller could not use", () => {
  const rider = (dice: unknown, extra: Record<string, unknown> = {}) => ({
    riders: [{ label: "x", dice, applies_to: "weapon", once_per_turn: false, ...extra }],
  });
  const slot = { kind: "slot", base: "2d8", base_level: 1, per_level: "1d8", max_dice: 5 };
  const choice = (key: string) => ({ key, label: "L", replace_on_level_up: false, pick: { kind: "asi_or_feat" }, count: { kind: "per_grant", amount: 1 } });

  it.each([
    ["a slot rider above spell level 9", rider({ ...slot, base_level: 10 })],
    ["a slot rider capped at 0 dice", rider({ ...slot, max_dice: 0 })],
    ["a rider with a non-boolean once_per_turn", rider({ kind: "scaling" }, { once_per_turn: "yes" })],
    ["a toggle that ends on nothing known", { toggle: { key: "t", label: "T", ends_on: "never" } }],
    ["a class_level amount with a multiplier of 0", { uses: { key: "a", label: "A", recharge: "long", pool: true, amount: { kind: "class_level", multiplier: 0 } } }],
  ])("drops %s", (_what, mechanics) => {
    const r = parseMechanics(mechanics);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.mechanics.riders).toBeUndefined();
    expect(r.mechanics.toggle).toBeUndefined();
    expect(r.mechanics.uses).toBeUndefined();
  });

  it("keeps the first of two choices that share a key", () => {
    const r = parseMechanics({ choices: [choice("a"), choice("a")] });
    expect(r.mechanics.choices).toHaveLength(1);
    expect(r.errors[0]).toMatch(/used twice/);
  });

  it("a spell pick with one blank or repeated class name among valid ones is rejected whole", () => {
    for (const lists of [["Wizard", "  "], ["Wizard", "Wizard"]]) {
      const r = parseMechanics({ choices: [{ ...choice("a"), pick: { kind: "spell", lists, level: 0 } }] });
      expect(r.mechanics.choices, JSON.stringify(lists)).toBeUndefined();
    }
  });

  it("grants keep the valid names and report a blank one", () => {
    const r = parseMechanics({ grants: { tools: ["Hammer", ""] } });
    expect(r.mechanics.grants).toEqual({ tools: ["Hammer"] });
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it.each([
    ["an attack with a delivery other than melee or ranged", { kind: "attack", attack: { delivery: "thrown", ability: "dex" } }],
    ["an attack by an unknown ability", { kind: "attack", attack: { delivery: "melee", ability: "luck" } }],
    ["a save whose DC reads an unknown ability", { kind: "save", save: { ability: "con", dc_ability: "luck", success: "none" } }],
  ])("drops an effect with %s", (_what, effect) => {
    const r = parseMechanics({ effect });
    expect(r.mechanics.effect).toBeUndefined();
    expect(r.errors.length).toBeGreaterThan(0);
  });
});

describe("parseMechanics uses costs", () => {
  const bad = [
    { key: "Ki", amount: 1 },
    { key: "ki", amount: 0 },
    { key: "ki", amount: 1.5 },
    { key: "ki" },
    "ki",
  ];
  it("a feature's own spend must be a keyed whole amount of at least 1", () => {
    expect(parseMechanics({ spends: { key: "ki_points", amount: 4 } })).toEqual({
      mechanics: { spends: { key: "ki_points", amount: 4 } },
      errors: [],
    });
    for (const spends of bad) {
      const r = parseMechanics({ spends });
      expect(r.mechanics.spends).toBeUndefined();
      expect(r.errors[0]).toMatch(/^spends/);
    }
  });
  it("sub-action and toggle spends are checked with their path", () => {
    const actions = parseMechanics({ actions: [{ name: "Dash", activation: "action", spends: { key: "x y", amount: 1 } }] });
    expect(actions.mechanics.actions).toEqual([{ name: "Dash", activation: "action" }]);
    expect(actions.errors[0]).toMatch(/^actions\[0\]\.spends\.key/);
    const toggle = parseMechanics({ toggle: { key: "r", label: "R", ends_on: "short_rest", spends: { key: "rage", amount: 0 } } });
    expect(toggle.mechanics.toggle).toEqual({ key: "r", label: "R", ends_on: "short_rest" });
    expect(toggle.errors[0]).toMatch(/^toggle\.spends\.amount/);
  });
  it("the retired costs_uses field is ignored, not carried", () => {
    const r = parseMechanics({ actions: [{ name: "A", activation: "action", costs_uses: 1 }], toggle: { key: "t", label: "T", ends_on: "short_rest", costs_uses: 1 } });
    expect(r.mechanics.actions).toEqual([{ name: "A", activation: "action" }]);
    expect(r.mechanics.toggle).toEqual({ key: "t", label: "T", ends_on: "short_rest" });
  });
  it("a rider's uses cost carries its pool key", () => {
    const rider = (cost: unknown) => ({ riders: [{ label: "x", dice: { kind: "fixed", expression: "1d6" }, applies_to: "weapon", once_per_turn: false, cost }] });
    const ok = parseMechanics(rider({ kind: "uses", key: "ki_points", amount: 1 }));
    expect(ok.errors).toEqual([]);
    expect(ok.mechanics.riders?.[0].cost).toEqual({ kind: "uses", key: "ki_points", amount: 1 });
    const noKey = parseMechanics(rider({ kind: "uses", amount: 1 }));
    expect(noKey.mechanics.riders?.[0].cost).toBeUndefined();
    expect(noKey.errors[0]).toMatch(/riders\[0\]\.cost\.key/);
    expect(parseMechanics(rider({ kind: "uses", key: "ki", amount: 0 })).mechanics.riders?.[0].cost).toBeUndefined();
  });
});

describe("parseMechanics ability_mod bonus", () => {
  const amount = (bonus: unknown) => ({
    uses: { key: "a", label: "A", recharge: "long", pool: false, amount: { kind: "ability_mod", ability: "cha", min: 1, bonus } },
  });
  it("accepts a positive or negative whole bonus and omits it when absent", () => {
    expect(parseMechanics(amount(1)).mechanics.uses?.amount).toEqual({ kind: "ability_mod", ability: "cha", min: 1, bonus: 1 });
    expect(parseMechanics(amount(-1)).mechanics.uses?.amount).toEqual({ kind: "ability_mod", ability: "cha", min: 1, bonus: -1 });
    expect(parseMechanics(amount(undefined)).mechanics.uses?.amount).toEqual({ kind: "ability_mod", ability: "cha", min: 1 });
  });
  it("rejects a fractional or non-numeric bonus and drops the uses", () => {
    for (const bonus of [1.5, "1", null]) {
      const r = parseMechanics(amount(bonus));
      expect(r.mechanics.uses).toBeUndefined();
      expect(r.errors[0]).toMatch(/uses\.amount\.bonus/);
    }
  });
});

describe("parseFeatPrerequisites", () => {
  it("is null for absent, empty or junk", () => {
    expect(parseFeatPrerequisites(null)).toBeNull();
    expect(parseFeatPrerequisites({})).toBeNull();
    expect(parseFeatPrerequisites("x")).toBeNull();
    expect(parseFeatPrerequisites({ level: 99, armor: "plate" })).toBeNull();
    expect(parseFeatPrerequisites({ level: 21 })).toBeNull();
    expect(parseFeatPrerequisites({ spellcasting: "yes" })).toBeNull();
    expect(parseFeatPrerequisites({ abilities: { any_of: { str: 0, dex: 31 } } })).toBeNull();
  });
  it("keeps valid parts", () => {
    expect(
      parseFeatPrerequisites({ level: 4, abilities: { any_of: { str: 13, dex: 13, foo: 9 } }, spellcasting: true, armor: "medium", fighting_style_feature: true }),
    ).toEqual({ level: 4, abilities: { any_of: { str: 13, dex: 13 } }, spellcasting: true, armor: "medium", fighting_style_feature: true });
  });
});

describe("parseFeatAbilityIncrease", () => {
  it("accepts the ASI and a single-ability feat", () => {
    const asi = { abilities: ["str", "dex", "con", "int", "wis", "cha"], amount: 2, split: true, max: 20 };
    expect(parseFeatAbilityIncrease(asi)).toEqual(asi);
    const single = { abilities: ["str", "dex"], amount: 1, split: false, max: 20 };
    expect(parseFeatAbilityIncrease(single)).toEqual(single);
  });
  it("is null when absent or invalid", () => {
    expect(parseFeatAbilityIncrease(null)).toBeNull();
    expect(parseFeatAbilityIncrease({})).toBeNull();
    expect(parseFeatAbilityIncrease({ abilities: ["xx"], amount: 1, split: false, max: 20 })).toBeNull();
    expect(parseFeatAbilityIncrease({ abilities: ["str"], amount: 0, split: false, max: 20 })).toBeNull();
    expect(parseFeatAbilityIncrease({ abilities: ["str"], amount: 2, split: true, max: 20 })).toBeNull();
    expect(parseFeatAbilityIncrease({ abilities: ["str"], amount: 1, split: false, max: 99 })).toBeNull();
  });
  it("a split increase needs two distinct abilities and an amount of 2", () => {
    expect(parseFeatAbilityIncrease({ abilities: ["str", "dex"], amount: 1, split: true, max: 20 })).toBeNull();
    expect(parseFeatAbilityIncrease({ abilities: ["str", "str"], amount: 2, split: true, max: 20 })).toBeNull();
  });
});

describe("spell picks and grants", () => {
  const spellChoice = (pick: unknown) => ({
    choices: [{ key: "k", label: "K", pick, count: { kind: "per_grant", amount: 2 }, replace_on_level_up: false }],
  });

  it("accepts a spell pick and round-trips it", () => {
    const pick = { kind: "spell", lists: ["Cleric", "Wizard"], level: 1, free_cast: true };
    const { mechanics, errors } = parseMechanics(spellChoice(pick));
    expect(errors).toEqual([]);
    expect(mechanics.choices?.[0].pick).toEqual(pick);
    expect(parseMechanics(JSON.parse(JSON.stringify(mechanics))).mechanics).toEqual(mechanics);
  });

  // Bug caught: a pick's casting ability was dropped on parse (or any string kept), so a feat's chosen spell cast with the default.
  it("keeps a pick's casting ability, the feat's raised one included, and refuses anything else", () => {
    for (const ability of ["int", "wis", "cha", "feat_ability_increase"]) {
      const pick = { kind: "spell", lists: [], level: 1, free_cast: true, casting_ability: ability };
      expect(parseMechanics(spellChoice(pick)).mechanics.choices?.[0].pick).toEqual(pick);
    }
    expect(parseMechanics(spellChoice({ kind: "spell", lists: [], level: 1, casting_ability: "str" })).errors).toHaveLength(1);
  });

  it("reads an absent free_cast as false", () => {
    const { mechanics } = parseMechanics(spellChoice({ kind: "spell", lists: ["Wizard"], level: 0 }));
    expect(mechanics.choices?.[0].pick).toEqual({ kind: "spell", lists: ["Wizard"], level: 0, free_cast: false });
  });

  it("rejects blank names, bad levels and a non-boolean free_cast", () => {
    for (const pick of [
      { kind: "spell", lists: ["  "], level: 0, free_cast: false },
      { kind: "spell", lists: "Wizard", level: 0, free_cast: false },
      { kind: "spell", lists: ["Wizard"], level: 10, free_cast: false },
      { kind: "spell", lists: ["Wizard"], level: 1.5, free_cast: false },
      { kind: "spell", lists: ["Wizard"], level: -1, free_cast: false },
      { kind: "spell", lists: ["Wizard"], level: 0, free_cast: "yes" },
    ]) {
      const { mechanics, errors } = parseMechanics(spellChoice(pick));
      expect(errors.length, JSON.stringify(pick)).toBeGreaterThan(0);
      expect(mechanics.choices).toBeUndefined();
    }
  });

  it("accepts empty lists (any class's list) and schools, normalised to lower case, and round-trips them", () => {
    const { mechanics, errors } = parseMechanics(
      spellChoice({ kind: "spell", lists: [], level: 1, free_cast: true, schools: ["Divination", "enchantment"] }),
    );
    expect(errors).toEqual([]);
    expect(mechanics.choices?.[0].pick).toEqual({ kind: "spell", lists: [], level: 1, free_cast: true, schools: ["divination", "enchantment"] });
    expect(parseMechanics(JSON.parse(JSON.stringify(mechanics))).mechanics).toEqual(mechanics);
  });

  it("rejects an unknown, repeated, empty or non-list schools value whole", () => {
    for (const schools of [["divination", "dowsing"], ["divination", "Divination"], [], "divination", [3]]) {
      const { mechanics, errors } = parseMechanics(spellChoice({ kind: "spell", lists: [], level: 1, schools }));
      expect(errors.length, JSON.stringify(schools)).toBeGreaterThan(0);
      expect(mechanics.choices).toBeUndefined();
    }
  });

  it("accepts grants, de-duplicating", () => {
    const { mechanics, errors } = parseMechanics({ grants: { skills: ["arcana", "arcana"], tools: ["Thieves' Tools"], languages: ["Elvish"] } });
    expect(errors).toEqual([]);
    expect(mechanics.grants).toEqual({ skills: ["arcana"], tools: ["Thieves' Tools"], languages: ["Elvish"] });
  });

  it("reads an all-empty grants object as absent, and rejects a non-key skill", () => {
    expect(parseMechanics({ grants: { skills: [], tools: [] } })).toEqual({ mechanics: {}, errors: [] });
    const { mechanics, errors } = parseMechanics({ grants: { skills: ["Not A Skill"] } });
    expect(errors.length).toBeGreaterThan(0);
    expect(mechanics.grants).toBeUndefined();
  });
});

describe("parseMechanics effect", () => {
  const thunder = {
    kind: "save",
    save: { ability: "con", dc_ability: "cha", success: "none" },
    dice: { "3": "1d6", "10": "2d6" },
    damage_type: "thunder",
  };

  it("round-trips a save effect on the feature", () => {
    const { mechanics, errors } = parseMechanics({ activation: "reaction", effect: thunder });
    expect(errors).toEqual([]);
    expect(mechanics.effect).toEqual(thunder);
  });

  it("round-trips an effect on a sub-action", () => {
    const flame = {
      kind: "save",
      save: { ability: "dex", dc_ability: "spell", success: "half" },
      dice: { "3": "2d8" },
      damage_type: "fire",
      area: "15-ft cone",
      add: [{ kind: "proficiency" }, { kind: "ability", ability: "int" }, { kind: "class_level" }],
    };
    const { mechanics, errors } = parseMechanics({ actions: [{ name: "Flamethrower", activation: "action", effect: flame }] });
    expect(errors).toEqual([]);
    expect(mechanics.actions?.[0].effect).toEqual(flame);
  });

  it("keeps an attack with the save it forces", () => {
    const { mechanics, errors } = parseMechanics({
      effect: {
        kind: "attack",
        attack: { delivery: "ranged", ability: "spell", range: "120 ft" },
        save: { ability: "wis", dc_ability: "spell", success: "none" },
        dice: { "1": "1d10" },
      },
    });
    expect(errors).toEqual([]);
    expect(mechanics.effect?.attack?.range).toBe("120 ft");
    expect(mechanics.effect?.save?.ability).toBe("wis");
  });

  // Telekinetic: the save DC reads the score the feat increased
  it("accepts the ability a feat raised as the source of a save DC or an attack bonus", () => {
    const save = parseMechanics({ effect: { kind: "save", save: { ability: "str", dc_ability: "feat_ability_increase", success: "none" } } });
    expect(save.errors).toEqual([]);
    expect(save.mechanics.effect?.save?.dc_ability).toBe("feat_ability_increase");
    const attack = parseMechanics({ effect: { kind: "attack", attack: { delivery: "ranged", ability: "feat_ability_increase" } } });
    expect(attack.errors).toEqual([]);
    expect(attack.mechanics.effect?.attack?.ability).toBe("feat_ability_increase");
  });

  it("allows a flat value and a save with no dice", () => {
    expect(parseMechanics({ effect: { kind: "heal", dice: { "1": "5" } } }).errors).toEqual([]);
    expect(parseMechanics({ effect: { kind: "save", save: { ability: "wis", dc_ability: "cha", success: "none" } } }).errors).toEqual([]);
  });

  it.each([
    ["an unknown kind", { kind: "explode" }, "effect.kind"],
    ["a bad dice expression", { kind: "damage", dice: { "1": "lots" } }, "effect.dice.1"],
    ["a level outside 1 to 20", { kind: "damage", dice: { "21": "1d6" } }, "effect.dice"],
    ["an attack with no attack block", { kind: "attack", dice: { "1": "1d6" } }, "effect.attack"],
    ["a save with no save block", { kind: "save", dice: { "1": "1d6" } }, "effect.save"],
    ["damage with no dice", { kind: "damage" }, "effect.dice"],
    ["an unknown ability in the save", { kind: "save", save: { ability: "luck", dc_ability: "cha", success: "half" } }, "effect.save"],
    ["a save that is neither half nor none", { kind: "save", save: { ability: "con", dc_ability: "cha", success: "all" } }, "effect.save.success"],
  ])("drops %s with a message", (_what, effect, path) => {
    const { mechanics, errors } = parseMechanics({ effect });
    expect(mechanics.effect).toBeUndefined();
    expect(errors.some(e => e.startsWith(path))).toBe(true);
  });

  it("drops an unknown damage type but keeps the effect", () => {
    const { mechanics, errors } = parseMechanics({ effect: { kind: "damage", dice: { "1": "1d6" }, damage_type: "sparkle" } });
    expect(mechanics.effect?.damage_type).toBeUndefined();
    expect(errors.some(e => e.startsWith("effect.damage_type"))).toBe(true);
  });

  it("drops a malformed sub-action effect and keeps the sub-action", () => {
    const { mechanics, errors } = parseMechanics({ actions: [{ name: "Zap", activation: "action", effect: { kind: "damage" } }] });
    expect(mechanics.actions?.[0].name).toBe("Zap");
    expect(mechanics.actions?.[0].effect).toBeUndefined();
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe("parseMechanics temporary hit points and floors", () => {
  it("accepts a temp_hp effect from dice or from add alone, like heal", () => {
    expect(parseMechanics({ effect: { kind: "temp_hp", dice: { "1": "1d8" }, add: [{ kind: "ability", ability: "int" }] } }).errors).toEqual([]);
    const { mechanics, errors } = parseMechanics({ effect: { kind: "temp_hp", add: [{ kind: "proficiency" }] } });
    expect(errors).toEqual([]);
    expect(mechanics.effect).toEqual({ kind: "temp_hp", add: [{ kind: "proficiency" }] });
  });

  it("drops a temp_hp effect with nothing to roll", () => {
    const { mechanics, errors } = parseMechanics({ effect: { kind: "temp_hp" } });
    expect(mechanics.effect).toBeUndefined();
    expect(errors.join(" ")).toContain("temporary hit point");
  });

  it("keeps a whole-number floor and reports anything else", () => {
    const effect = (min: unknown) => ({ effect: { kind: "heal", add: [{ kind: "ability", ability: "cha" }], min } });
    expect(parseMechanics(effect(1)).mechanics.effect?.min).toBe(1);
    expect(parseMechanics(effect(0)).mechanics.effect?.min).toBe(0);
    for (const bad of [-1, 1.5, "1", null]) {
      const r = parseMechanics(effect(bad));
      expect(r.mechanics.effect?.min).toBeUndefined();
      expect(r.errors.join(" ")).toContain("min");
    }
  });
});

describe("parseMechanics flat riders", () => {
  const rider = (dice: unknown) => ({
    riders: [{ label: "Aura", dice, applies_to: "weapon", once_per_turn: false }],
  });

  it("reads add and an optional minimum", () => {
    const flat = { kind: "flat", add: [{ kind: "ability", ability: "cha" }], min: 1 };
    const { mechanics, errors } = parseMechanics(rider(flat));
    expect(errors).toEqual([]);
    expect(mechanics.riders?.[0].dice).toEqual(flat);
    expect(parseMechanics(rider({ kind: "flat", add: [{ kind: "proficiency" }] })).mechanics.riders?.[0].dice).toEqual({ kind: "flat", add: [{ kind: "proficiency" }] });
  });

  it("drops a flat rider with nothing to add or a bad minimum", () => {
    for (const bad of [{ kind: "flat" }, { kind: "flat", add: [] }, { kind: "flat", add: [{ kind: "ability", ability: "cha" }], min: -2 }]) {
      const r = parseMechanics(rider(bad));
      expect(r.mechanics.riders).toBeUndefined();
      expect(r.errors.length).toBeGreaterThan(0);
    }
  });
});

describe("parseMechanics the reserved wild_shape key", () => {
  it("accepts it as a cost on a feature, an action and a rider", () => {
    const cost = { key: "wild_shape", amount: 1 };
    const { mechanics, errors } = parseMechanics({
      activation: "bonus_action",
      spends: cost,
      actions: [{ name: "Form", activation: "bonus_action", spends: cost }],
      riders: [{ label: "Lunar", dice: { kind: "fixed", expression: "1d6" }, applies_to: "weapon", once_per_turn: false, cost: { kind: "uses", ...cost } }],
    });
    expect(errors).toEqual([]);
    expect(mechanics.spends).toEqual(cost);
    expect(mechanics.actions?.[0].spends).toEqual(cost);
    expect(mechanics.riders?.[0].cost).toEqual({ kind: "uses", ...cost });
  });

  it("refuses it as the key of a feature's own pool", () => {
    const { mechanics, errors } = parseMechanics({
      uses: { key: "wild_shape", label: "Wild Shape", amount: { kind: "fixed", value: 2 }, recharge: "short", pool: false },
    });
    expect(mechanics.uses).toBeUndefined();
    expect(errors.join(" ")).toContain("reserved");
  });
});

describe("parseMechanics: what a creature the app plays reads (#911 wave 8)", () => {
  const full = {
    uses: { key: "smite", label: "Smite", amount: { kind: "fixed", value: 1 }, recharge: "long", pool: false, free_spell: "srd_srd_2024_divine_smite" },
    scaling: { label: "Hands", values: { "1": "1d6" }, use: "unarmed_die" },
    toggle: { key: "rage", label: "Rage", ends_on: "short_rest", condition: "Raging" },
    riders: [{ label: "Smite", dice: { kind: "fixed", expression: "1d8" }, applies_to: "melee_weapon", once_per_turn: false, auto: true, needs: "advantage_or_adjacent_ally", against: ["fiend", "undead"], with: "Divine Smite" }],
    actions: [{ name: "Flurry", activation: "bonus_action", effect: { kind: "unarmed_strikes", count: { "2": 2, "10": 3 } } }],
    effect: { kind: "extra_action" },
  };

  // Bug caught: a field the fight reads dropped by the parser, so a row that holds it reads as a row without it.
  it("keeps every new field a feature can carry", () => {
    const { mechanics, errors } = parseMechanics(full);
    expect(errors).toEqual([]);
    expect(mechanics).toEqual(full);
  });

  // Bug caught: a bad value accepted (it would read as a rule), or an unarmed strikes effect with no count (it would make none).
  it.each([
    { name: "a free spell that is not text", patch: { uses: { ...full.uses, free_spell: 3 } }, path: "uses.free_spell" },
    { name: "a scaling use the app does not know", patch: { scaling: { ...full.scaling, use: "other" } }, path: "scaling.use" },
    { name: "a toggle condition that is not text", patch: { toggle: { ...full.toggle, condition: 3 } }, path: "toggle.condition" },
    { name: "a rider auto that is not true", patch: { riders: [{ ...full.riders[0], auto: false }] }, path: "riders[0].auto" },
    { name: "a rider condition the app does not know", patch: { riders: [{ ...full.riders[0], needs: "always" }] }, path: "riders[0].needs" },
    { name: "an empty list of creature types", patch: { riders: [{ ...full.riders[0], against: [] }] }, path: "riders[0].against" },
    { name: "unarmed strikes with no count", patch: { actions: [{ ...full.actions[0], effect: { kind: "unarmed_strikes" } }] }, path: "actions[0].effect.count" },
  ])("reports $name", ({ patch, path }) => {
    expect(parseMechanics({ ...full, ...patch }).errors.join("\n")).toContain(path);
  });
});

// A smite's free cast is matched by this id: dropped by the parser, the free cast never pays; kept when it is not text, it matches nothing silently.
describe("the spell a rider's slot casts", () => {
  const rider = (spell: unknown) => ({ riders: [{ label: "Blow", dice: { kind: "fixed", expression: "1d8" }, applies_to: "melee_weapon", once_per_turn: false, cost: { kind: "spell_slot", spell } }] });

  it("is kept", () => {
    expect(parseMechanics(rider("srd_x")).mechanics.riders?.[0].cost).toEqual({ kind: "spell_slot", spell: "srd_x" });
  });

  it("is refused when it is not text", () => {
    expect(parseMechanics(rider(3)).errors).toEqual([expect.stringContaining("cost.spell")]);
  });
});

describe("weapon_dice", () => {
  // Bug caught: a damage dice rule read with a typo'd target or no effect, doing nothing and saying nothing (the parser's job is to refuse it).
  it("reads a rule and refuses an unknown target, an unknown key, a bad number and a rule that does nothing", () => {
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2 }] })).toEqual({ mechanics: { weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2 }] }, errors: [] });
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "all", treat_below_as: 3 }] }).errors).toEqual([]);
    expect(parseMechanics({ weapon_dice: [{ applies_to: "two_hands", which: "weapon", reroll_up_to: 2 }] }).errors[0]).toMatch(/applies_to/);
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2, reroll: 1 }] }).errors[0]).toMatch(/unknown key/);
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "most", reroll_up_to: 2 }] }).errors[0]).toMatch(/which/);
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 0 }] }).errors[0]).toMatch(/reroll_up_to/);
    expect(parseMechanics({ weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon" }] }).errors[0]).toMatch(/does nothing/);
    expect(parseMechanics({ weapon_dice: "x" }).errors[0]).toMatch(/expected a list/);
  });
  // The new rider targets are accepted by the rider parser, the one place an AI or an editor's JSON meets them.
  it("accepts the grip targets on a rider", () => {
    for (const applies_to of ["one_handed_alone", "melee_two_hands"]) {
      expect(parseMechanics({ riders: [{ label: "x", dice: { kind: "fixed", expression: "2" }, applies_to, once_per_turn: false, auto: true }] }).errors).toEqual([]);
    }
  });
});

describe("a granted spell's level", () => {
  const grantWith = (level: unknown) => parseMechanics({ grants: { spells: [{ spell_id: "misty_step", level }] } });

  // Bug caught: the level was dropped on parse, so a spell meant for level 3 was given at once.
  it("keeps a whole level from 1 to 20 and writes none when absent", () => {
    expect(grantWith(3).mechanics.grants?.spells).toEqual([{ spell_id: "misty_step", level: 3 }]);
    expect(grantWith(3).errors).toEqual([]);
    expect(parseMechanics({ grants: { spells: [{ spell_id: "misty_step" }] } }).mechanics.grants?.spells).toEqual([{ spell_id: "misty_step" }]);
  });

  // Bug caught: an out-of-range or non-number level was stored, and the server compared against nonsense.
  it.each([0, 21, "3", 2.5])("refuses %j and leaves the level out", (level) => {
    const { mechanics, errors } = grantWith(level);
    expect(errors).toEqual(["grants.spells[0].level: expected a level from 1 to 20"]);
    expect(mechanics.grants?.spells).toEqual([{ spell_id: "misty_step" }]);
  });
});

describe("parseMechanics option_of (#1296 wave 3)", () => {
  // Bug: a dropped option_of reads an infusion row as a plain feature, so it never reaches the infusion list.
  it("keeps a valid option_of", () => {
    expect(parseMechanics({ option_of: { set: "artificer_infusion", min_level: 6 } })).toEqual({
      mechanics: { option_of: { set: "artificer_infusion", min_level: 6 } },
      errors: [],
    });
  });
  // Bug: an unknown set or a level below 1 or fractional accepted, so a row is offered nowhere or from level 0.
  it.each([
    [{ set: "nonsense", min_level: 2 }],
    [{ set: "artificer_infusion", min_level: 0 }],
    [{ set: "artificer_infusion", min_level: 2.5 }],
    [{ set: "artificer_infusion" }],
    ["artificer_infusion"],
  ])("rejects a bad option_of %j", (option_of) => {
    const { mechanics, errors } = parseMechanics({ option_of });
    expect(errors).toHaveLength(1);
    expect(mechanics.option_of).toBeUndefined();
  });
});
