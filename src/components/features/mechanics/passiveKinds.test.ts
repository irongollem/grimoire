import { describe, expect, it } from "vitest";
import { PASSIVE_EFFECT_KINDS, type PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { parseMechanics } from "@/rules/features/mechanics";
import { tidyMechanics } from "./mechanicsDraft";
import { summarizeMechanics } from "./mechanicsSummary";
import {
  amountOfKind,
  AMOUNT_KIND_OPTIONS,
  describePassive,
  namesFromText,
  newPassive,
  PASSIVE_KIND_OPTIONS,
  PASSIVE_KIND_SPECS,
  passiveOfKind,
  ROLL_OPTIONS,
  testOfRoll,
  toggleInList,
  withPassiveField,
  wholeNumberOrUndefined,
  withTestPart,
  withWhen,
} from "./passiveKinds";

/** Kinds whose blank has text the DM must fill in, so the blank alone is reported, not accepted. */
const NEEDS_TEXT = new Set(["defense", "condition_immunity", "condition", "note"]);

describe("the registry", () => {
  // Bug: a kind added to the vocabulary with no editor entry would be unauthorable, or crash the editor.
  it("has one entry per kind in the vocabulary, each offered in the kind picker", () => {
    expect(Object.keys(PASSIVE_KIND_SPECS).sort()).toEqual([...PASSIVE_EFFECT_KINDS].sort());
    expect(PASSIVE_KIND_OPTIONS.map((o) => o.value).sort()).toEqual([...PASSIVE_EFFECT_KINDS].sort());
  });

  // Bug: a blank the parser rejects for a reason the DM cannot see ("Add effect" producing an error on an untouched form).
  it.each(PASSIVE_EFFECT_KINDS)("a new %s effect is something the parser accepts once its text is filled in", (kind) => {
    const blank = newPassive(kind);
    expect(blank.kind).toBe(kind);
    const { errors } = parseMechanics({ passive: [blank] });
    expect(errors.length > 0).toBe(NEEDS_TEXT.has(kind));
  });

  it.each(PASSIVE_EFFECT_KINDS)("a %s effect reads as one line once its text is filled in", (kind) => {
    const filled: PassiveEffect = NEEDS_TEXT.has(kind)
      ? ({ ...newPassive(kind), text: "x", name: "Poisoned", damage_types: ["fire"], conditions: ["Poisoned"] } as unknown as PassiveEffect)
      : newPassive(kind);
    expect(PASSIVE_KIND_SPECS[kind].describe(filled).length).toBeGreaterThan(0);
  });

  // Bug: a blank text effect printed an empty bullet in the summary.
  it("the summary names a kind whose text is still blank rather than printing an empty line", () => {
    expect(summarizeMechanics({ passive: [newPassive("note")] })[0]?.lines).toEqual(["A reminder"]);
  });

  it("every amount kind and every roll kind offered starts as something the parser accepts", () => {
    for (const { value } of AMOUNT_KIND_OPTIONS) {
      const effect: PassiveEffect = { kind: "ac_bonus", add: [amountOfKind(value as never)] };
      expect(parseMechanics({ passive: [effect] }).errors, value).toEqual([]);
    }
    for (const { value } of ROLL_OPTIONS) {
      const effect: PassiveEffect = { kind: "d20_mode", mode: "advantage", test: testOfRoll(value as never) };
      expect(parseMechanics({ passive: [effect] }).errors, value).toEqual([]);
    }
  });
});

describe("editing helpers", () => {
  it("changing kind keeps `when`, and keeps `side` only where the new kind has one", () => {
    const from = { ...newPassive("d20_mode"), side: "against" as const, when: { toggle: "raging" } };
    expect(passiveOfKind("d20_bonus", from)).toMatchObject({ kind: "d20_bonus", side: "against", when: { toggle: "raging" } });
    expect(passiveOfKind("ac_bonus", from)).not.toHaveProperty("side");
    expect(passiveOfKind("ac_bonus", from)).toHaveProperty("when");
  });

  it("clearing the last part of `when` removes it, so the stored effect stays minimal", () => {
    const e = withWhen(newPassive("ac_bonus"), "shield", true);
    expect(e.when).toEqual({ shield: true });
    expect(withWhen(e, "shield", undefined)).not.toHaveProperty("when");
    expect(withWhen(e, "toggle", "")).toMatchObject({ when: { shield: true } });
    expect(withWhen(e, "armor", "not_heavy")).toMatchObject({ when: { shield: true, armor: "not_heavy" } });
  });

  it("changing the roll kind keeps the abilities a check and a save share, and drops the rest", () => {
    expect(testOfRoll("save", { roll: "check", abilities: ["wis"], unproficient_only: true })).toEqual({ roll: "save", abilities: ["wis"] });
    expect(testOfRoll("attack", { roll: "check", abilities: ["wis"] })).toEqual({ roll: "attack" });
    // Bug guard: a stale skill_only left on a check that was switched to a save and back would still limit Jack of All Trades.
    expect(testOfRoll("check", testOfRoll("save", { roll: "check", skill_only: true }))).toEqual({ roll: "check" });
  });

  it("an emptied list part of a test is removed", () => {
    expect(withTestPart({ roll: "save", abilities: ["dex"] }, "abilities", undefined)).toEqual({ roll: "save" });
    expect(withTestPart({ roll: "save" }, "against", [])).toEqual({ roll: "save" });
    expect(withTestPart({ roll: "save" }, "against", ["poison"])).toEqual({ roll: "save", against: ["poison"] });
  });

  it("a ticked list keeps the sheet's order and an emptied list is none", () => {
    expect(toggleInList(["wis"], "str", true, ["str", "dex", "con", "int", "wis", "cha"])).toEqual(["str", "wis"]);
    expect(toggleInList(["wis"], "wis", false, ["str", "wis"])).toBeUndefined();
  });

  it("names are split on commas and blanks are dropped", () => {
    expect(namesFromText("fire, cold ,, ")).toEqual(["fire", "cold"]);
  });

  it("withPassiveField removes a key set to undefined", () => {
    expect(withPassiveField(newPassive("sense"), "feet", 30)).toHaveProperty("feet", 30);
    expect(withPassiveField(newPassive("auto_crit_against"), "within_feet", undefined)).not.toHaveProperty("within_feet");
  });
});

describe("round trip through the draft", () => {
  // Bug: an effect lost a field between the form, tidyMechanics and the parser (a `when` or a test dropped on save).
  it("every kind survives tidyMechanics and parseMechanics unchanged", () => {
    for (const kind of PASSIVE_EFFECT_KINDS) {
      if (NEEDS_TEXT.has(kind)) continue;
      const effect = withWhen(newPassive(kind), "shield", false);
      const { mechanics, errors } = parseMechanics(tidyMechanics({ passive: [effect] }));
      expect(errors, kind).toEqual([]);
      expect(mechanics.passive, kind).toEqual([effect]);
    }
  });

  it("an emptied passive list leaves the mechanics without the part", () => {
    expect(tidyMechanics({ passive: [], activation: "action" })).toEqual({ activation: "action" });
  });
});

describe("the summary", () => {
  // Bug: the 2024 Jack of All Trades read the same as the 2014 one, so an author could not tell the two apart.
  it("says a check is limited to one made with a skill", () => {
    const groups = summarizeMechanics({
      passive: [{ kind: "d20_bonus", test: { roll: "check", unproficient_only: true, skill_only: true }, add: [{ kind: "proficiency", multiplier: 0.5 }] }],
    });
    expect(groups[0].lines[0]).toContain("made with a skill");
  });

  it("lists each effect as a line, noting `against` and a `when`", () => {
    const groups = summarizeMechanics({
      passive: [
        { kind: "ac_base", label: "Unarmored Defense", base: 10, add: [{ kind: "ability", ability: "dex" }, { kind: "ability", ability: "con" }], allows_shield: true, when: { armor: "none" } },
        { kind: "d20_mode", mode: "disadvantage", side: "against", test: { roll: "attack" } },
        { kind: "d20_bonus", test: { roll: "check", unproficient_only: true }, add: [{ kind: "proficiency", multiplier: 0.5 }] },
      ],
    });
    expect(groups).toEqual([
      {
        heading: "Always in effect",
        lines: [
          "AC 10 + DEX modifier + CON modifier, shield allowed (armor: no armor)",
          "Disadvantage on attack rolls, against the bearer",
          "half proficiency bonus to ability checks you are not proficient in",
        ],
      },
    ]);
  });

  it("reads a prompted save with its failure effects", () => {
    expect(describePassive({ ...newPassive("prompt_save"), on_fail: [{ kind: "condition", name: "Poisoned" }] } as PassiveEffect)).toBe(
      "CON save, DC 8 + proficiency bonus + CON modifier, at long rest; on a failure: Poisoned",
    );
  });
});

describe("hp_max_multiply", () => {
  // Bug: the multiplier read as a blank bullet, and a new one started at 0, which the parser refuses.
  it("reads in words and starts at half", () => {
    expect(describePassive({ kind: "hp_max_multiply", factor: 0.5 })).toBe("Hit point maximum x 0.5");
    expect(newPassive("hp_max_multiply")).toEqual({ kind: "hp_max_multiply", factor: 0.5 });
  });
});

describe("armor_speed_exempt and the Strength limit", () => {
  // Bug: the dwarf's exemption read as a blank bullet, and a Strength-limited effect did not say so.
  it("reads in words, with the Strength limit and the light-or-none armor in the `when`", () => {
    expect(describePassive({ kind: "armor_speed_exempt" })).toBe("Speed is not reduced by wearing heavy armor");
    expect(newPassive("armor_speed_exempt")).toEqual({ kind: "armor_speed_exempt" });
    expect(describePassive({ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: -10 }], when: { armor: "light_or_none", strength_below: 15 } })).toBe(
      "-10 ft fly speed (armor: light armor or none, Strength below 15)",
    );
  });
});

describe("armor_restriction", () => {
  // Bug: the restriction read as a blank bullet in the summary, so a feature's gear rule was invisible on its sheet.
  it("reads as the gear it forbids", () => {
    expect(describePassive({ kind: "armor_restriction", forbids: ["light", "shield"] })).toBe("Can't use light armor, shields");
  });
});

describe("an item effect's own conditions in words", () => {
  const ring: PassiveEffect = { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] };

  // Bug caught: an Ioun stone's "works without being worn" printed as nothing (or as "equipped", its opposite), and attunement as the bare word.
  // Bug caught: a ring's save bonus worded "1 to saving throws", without its sign.
  it("words a roll bonus with its sign, its dice, or both", () => {
    const bonus = (more: object) => describePassive({ kind: "d20_bonus", test: { roll: "save" }, add: [], ...more } as PassiveEffect);
    expect(bonus({ add: [{ kind: "flat", value: 1 }] })).toBe("+1 to saving throws");
    expect(bonus({ add: [{ kind: "flat", value: -2 }] })).toBe("-2 to saving throws");
    expect(bonus({ dice: "1d4" })).toBe("+1d4 to saving throws");
    expect(bonus({ dice: "-1d4" })).toBe("-1d4 to saving throws");
    expect(bonus({ add: [{ kind: "flat", value: 2 }], dice: "1d4" })).toBe("+2 + 1d4 to saving throws");
  });

  it("says 'needs attunement' and 'works without being worn', and 'equipped' for the usual case", () => {
    expect(describePassive({ ...ring, when: { attuned: true } })).toContain("needs attunement");
    expect(describePassive({ ...ring, when: { equipped: false } })).toContain("works without being worn");
    expect(describePassive({ ...ring, when: { equipped: false } })).not.toMatch(/\bequipped\b/);
    expect(describePassive({ ...ring, when: { equipped: true } })).toContain("equipped");
  });
});

describe("number and side fields", () => {
  // Bug: a decimal in a whole-number field was kept and the effect then failed to parse.
  it("reads a count as a whole number, and blank or a fraction as unset", () => {
    expect(wholeNumberOrUndefined("3")).toBe(3);
    expect(wholeNumberOrUndefined("2.5")).toBeUndefined();
    expect(wholeNumberOrUndefined("")).toBeUndefined();
  });

  // Bug: "Applies to" was offered for auto_crit_against, and the bearer's own rolls made the bearer's attacks critical.
  it("does not offer a side for a critical-hit-against effect", () => {
    expect(PASSIVE_KIND_SPECS.auto_crit_against.side).toBeFalsy();
    expect(passiveOfKind("auto_crit_against", { ...newPassive("d20_mode"), side: "by" as const })).toMatchObject({ side: "against" });
  });
});

describe("the defense editor (#911 wave 6)", () => {
  const read = (effect: PassiveEffect) => PASSIVE_KIND_SPECS.defense.describe(effect);
  // Bug caught: a nonmagical resistance read "Resistance to bludgeoning, piercing, slashing damage", which says it holds against a magic sword too.
  it("words a defense the way a stat block does, qualifiers included", () => {
    expect(read({ kind: "defense", level: "resistance", damage_types: ["fire"] })).toBe("Resistance to fire damage");
    expect(read({ kind: "defense", level: "resistance", damage_types: ["bludgeoning", "piercing", "slashing"], unless: ["magical"] })).toBe(
      "Resistance to bludgeoning, piercing, and slashing from nonmagical attacks",
    );
    expect(read({ kind: "defense", level: "resistance", damage_types: ["all"], except: ["psychic"] })).toBe("Resistance to all damage except psychic");
    expect(read({ kind: "defense", level: "vulnerability", damage_types: ["all"] })).toBe("Vulnerability to all damage");
  });

  // Bug caught: the Except choices showed under a list of single types, where the parser refuses them.
  it("offers Except only for All damage, and the qualifiers it authors parse", () => {
    const except = PASSIVE_KIND_SPECS.defense.fields.find((f) => f.key === "except");
    expect(except?.showIf?.({ damage_types: ["fire"] })).toBe(false);
    expect(except?.showIf?.({ damage_types: ["all"] })).toBe(true);
    const effect = withPassiveField({ kind: "defense", level: "resistance", damage_types: ["all"] }, "except", ["psychic"]);
    expect(parseMechanics({ passive: [effect] }).errors).toEqual([]);
  });
});

describe("ability_score", () => {
  // Bug: the amulet read as a blank bullet, and a new one started with a value the parser refuses.
  it("reads in words and starts as an Amulet of Health", () => {
    expect(describePassive({ kind: "ability_score", ability: "con", op: "at_least", value: 19 })).toBe("Constitution at least 19");
    expect(describePassive({ kind: "ability_score", ability: "str", op: "add", value: 2, max: 22 })).toBe("+2 Strength (max 22)");
    expect(newPassive("ability_score")).toEqual({ kind: "ability_score", ability: "con", op: "at_least", value: 19 });
  });
});
