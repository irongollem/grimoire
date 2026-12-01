import { describe, expect, it } from "vitest";
import { inventionPassive, inventionWeaponMagic } from "./passive.ts";

const held = { attuned: false };

describe("inventionPassive", () => {
  // Bug caught: the approve function dropping declared bonuses, so a +1 item gave nothing in play.
  it("turns ac_bonus, save_bonus and resistance into effects", () => {
    const { passive } = inventionPassive(
      [{ kind: "ac_bonus", value: 1 }, { kind: "save_bonus", value: 2 }, { kind: "resistance", damage_type: "Fire" }],
      held,
    );
    expect(passive).toEqual([
      { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] },
      { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 2 }] },
      { kind: "defense", level: "resistance", damage_types: ["fire"] },
    ]);
  });

  // Bug caught: an attunement item's effects working before attunement, or a plain item's effects waiting on a never-set flag.
  it("asks for attunement only when the item needs it", () => {
    const attuned = inventionPassive([{ kind: "ac_bonus", value: 1 }], { attuned: true }).passive;
    expect(attuned).toEqual([{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { attuned: true } }]);
    expect(inventionPassive([{ kind: "ac_bonus", value: 1 }], held).passive[0]).not.toHaveProperty("when");
  });

  // Bug caught: an advantage target the engine can name being left as prose, or a guess applied to every roll.
  it.each([
    ["Stealth", { roll: "check", skills: ["stealth"] }],
    ["Dexterity saving throws", { roll: "save", abilities: ["dex"] }],
    ["Wisdom checks", { roll: "check", abilities: ["wis"] }],
    ["initiative", { roll: "initiative" }],
    ["death saving throws", { roll: "death_save" }],
  ])("maps advantage on %s", (on, test) => {
    expect(inventionPassive([{ kind: "advantage", on }], held).passive).toEqual([{ kind: "d20_mode", test, mode: "advantage" }]);
  });

  // Bug caught: an advantage the engine cannot name silently vanishing, or becoming advantage on everything.
  it("keeps an unnameable advantage as prose and says so", () => {
    const out = inventionPassive([{ kind: "advantage", on: "attacks against goblins" }], held);
    expect(out.passive).toEqual([]);
    expect(out.unmapped).toEqual(["Advantage on attacks against goblins is in the item's text only, not applied automatically."]);
  });

  // Bug caught: a weapon's attack bonus becoming a held-item effect that bonuses every attack the wearer makes.
  it("leaves attack bonuses and the non-passive kinds out", () => {
    const out = inventionPassive(
      [{ kind: "attack_bonus", value: 1 }, { kind: "extra_damage", dice: "1d4", damage_type: "fire" }, { kind: "healing", dice: "2d4" }, { kind: "spell", name: "Light", level: 0 }, { kind: "charges", max: 3, recharge: null }, { kind: "minor", text: "x" }],
      held,
    );
    expect(out).toEqual({ passive: [], unmapped: [] });
  });
});

describe("inventionWeaponMagic", () => {
  // Bug caught: a declared +1 to hit staying prose on a weapon, so the approved item attacked like a mundane one.
  it("maps attack_bonus and extra_damage on a weapon to mechanics.weapon, magical", () => {
    const out = inventionWeaponMagic([{ kind: "attack_bonus", value: 1 }, { kind: "extra_damage", dice: "1d6", damage_type: "Fire" }], "weapon");
    expect(out.weapon).toEqual({ attack: 1, damage: 1, magical: true, extra: [{ label: "Extra damage", dice: "1d6", type: "fire" }] });
    expect(inventionWeaponMagic([{ kind: "attack_bonus", value: 1 }], "ammunition").weapon).toEqual({ attack: 1, damage: 1, magical: true });
  });

  // Bug caught: a ring's attack bonus becoming weapon magic it could never use.
  it("gives nothing to an item that is not a weapon or ammunition", () => {
    expect(inventionWeaponMagic([{ kind: "attack_bonus", value: 1 }], "ring")).toEqual({ weapon: null, unmapped: [] });
  });

  // Bug caught: an invented damage type written to the row, which the rules would refuse to read.
  it("keeps a damage type the engine does not know in the text and says so", () => {
    const out = inventionWeaponMagic([{ kind: "extra_damage", dice: "1d6", damage_type: "sunlight" }], "weapon");
    expect(out.weapon).toBeNull();
    expect(out.unmapped).toHaveLength(1);
  });
});
