import { MONSTER_TYPES } from "../../types/monster.types";
import { describe, expect, it } from "vitest";
import { parseItemArmor, parseItemBases, parseItemMechanics } from "./itemRules";

describe("parseItemArmor", () => {
  it("reads body armour with all its parts, and a shield", () => {
    const plate = { kind: "body", category: "heavy", base: 18, dex: "none", strength: 15, stealth_disadvantage: true };
    expect(parseItemArmor(plate)).toEqual({ value: plate, errors: [] });
    expect(parseItemArmor({ kind: "body", category: "medium", base: 14, dex: 2 }).value).toEqual({ kind: "body", category: "medium", base: 14, dex: 2 });
    expect(parseItemArmor({ kind: "shield", bonus: 2 })).toEqual({ value: { kind: "shield", bonus: 2 }, errors: [] });
  });

  it("null is not armour, and says nothing wrong", () => {
    expect(parseItemArmor(null)).toEqual({ value: null, errors: [] });
  });

  // Bug caught: an armour with a key this app does not know (a typo for `strength`) was accepted and the Strength rule silently never applied.
  it("refuses an unknown key, and names it", () => {
    const r = parseItemArmor({ kind: "body", category: "heavy", base: 18, dex: "none", strenght: 15 });
    expect(r.value).toBeNull();
    expect(r.errors).toEqual(["armor.strenght: unknown key"]);
    expect(parseItemArmor({ kind: "shield", bonus: 2, base: 1 }).errors).toEqual(["armor.base: unknown key"]);
  });

  it("refuses values it does not know", () => {
    expect(parseItemArmor({ kind: "body", category: "exotic", base: 18, dex: "none" }).errors).toEqual(["armor.category: expected light, medium or heavy"]);
    expect(parseItemArmor({ kind: "body", category: "heavy", base: "18", dex: "none" }).errors).toEqual(["armor.base: expected a whole number from 0 to 40"]);
    expect(parseItemArmor({ kind: "body", category: "heavy", base: 18, dex: "capped" }).errors).toEqual(["armor.dex: expected full, none or a whole-number cap from 0 to 10"]);
    expect(parseItemArmor({ kind: "body", category: "heavy", base: 18, dex: -1 }).value).toBeNull();
    expect(parseItemArmor({ kind: "body", category: "heavy", base: 18, dex: "none", strength: 0 }).value).toBeNull();
    expect(parseItemArmor({ kind: "body", category: "heavy", base: 18, dex: "none", stealth_disadvantage: false }).errors).toEqual(["armor.stealth_disadvantage: expected true, or leave it out"]);
    expect(parseItemArmor({ kind: "shield", bonus: 1.5 }).value).toBeNull();
    expect(parseItemArmor({ kind: "ring" }).errors).toEqual(["armor.kind: expected body or shield, got 'ring'"]);
    expect(parseItemArmor("18").errors).toEqual(["armor: expected an object or null"]);
  });
});

describe("parseItemMechanics", () => {
  it("reads a passive list the effect parser accepts, and an empty object", () => {
    const passive = [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { attuned: true } }];
    expect(parseItemMechanics({ passive })).toEqual({ value: { passive }, errors: [] });
    expect(parseItemMechanics({})).toEqual({ value: {}, errors: [] });
  });

  // Bug caught: an item with one unreadable effect kept the others, so it looked fine and gave half its magic.
  it("refuses the whole value when one effect is unreadable, and names it", () => {
    const r = parseItemMechanics({ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }, { kind: "teleport" }] });
    expect(r.value).toEqual({});
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors.join(" ")).toMatch(/mechanics\.passive/);
  });

  it("refuses an unknown key and a value that is not an object", () => {
    expect(parseItemMechanics({ passive: [], uses: 3 }).errors).toEqual(["mechanics.uses: unknown key"]);
    expect(parseItemMechanics(null).errors).toEqual(["mechanics: expected an object"]);
  });

  it("reads a weapon's magic, beside the passive effects", () => {
    const weapon = { attack: 1, damage: 1, magical: true, crit_from: 19, extra: [{ label: "Bane", dice: "3d6", type: "fire", against: ["dragon"], on: "natural_20", choice: true }] };
    const passive = [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }];
    expect(parseItemMechanics({ passive, weapon })).toEqual({ value: { passive, weapon }, errors: [] });
  });

  // Bug caught: a weapon saved with a value no roll can use (a critical on 1, dice that are not dice) crashed or was ignored in a fight.
  it.each([
    [{ attack: 1.5 }, "mechanics.weapon.attack"],
    [{ damage: 11 }, "mechanics.weapon.damage"],
    [{ magical: false }, "mechanics.weapon.magical"],
    [{ crit_from: 1 }, "mechanics.weapon.crit_from"],
    [{ keen: true }, "mechanics.weapon.keen: unknown key"],
    [{ extra: {} }, "mechanics.weapon.extra"],
    [{ extra: [{ label: " ", dice: "1d6" }] }, "mechanics.weapon.extra[0].label"],
    [{ extra: [{ label: "Fire", dice: "lots" }] }, "mechanics.weapon.extra[0].dice"],
    [{ extra: [{ label: "Fire", dice: "1d6", type: "warm" }] }, "mechanics.weapon.extra[0].type"],
    [{ extra: [{ label: "Fire", dice: "1d6", against: ["Dragon"] }] }, "mechanics.weapon.extra[0].against"],
    [{ extra: [{ label: "Fire", dice: "1d6", against: [] }] }, "mechanics.weapon.extra[0].against"],
    [{ extra: [{ label: "Fire", dice: "1d6", against: ["dragons"] }] }, "mechanics.weapon.extra[0].against"],
    [{ extra: [{ label: "Fire", dice: "1d6", on: "hit" }] }, "mechanics.weapon.extra[0].on"],
    [{ extra: [{ label: "Fire", dice: "1d6", choice: false }] }, "mechanics.weapon.extra[0].choice"],
    [{ extra: [{ label: "Fire", dice: "1d6", once: true }] }, "mechanics.weapon.extra[0].once: unknown key"],
    ["sharp", "mechanics.weapon: expected an object"],
  ])("refuses %j whole", (weapon, error) => {
    const r = parseItemMechanics({ weapon });
    expect(r.value).toEqual({});
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].startsWith(error)).toBe(true);
  });
});

describe("parseItemBases", () => {
  const full = { name: "{base} of Wounding", items: [{ item: "srd_longsword", image_url: "https://x/a.webp", focal_point: { x: 50, y: 30 } }, { item: "srd_greatsword" }] };

  it("reads a list with its pictures and name pattern, and null as no bases", () => {
    expect(parseItemBases(full)).toEqual({ value: full, errors: [] });
    expect(parseItemBases(null)).toEqual({ value: null, errors: [] });
  });

  // Bug caught: the same base listed twice let a shop stock one thing in two identical lines.
  it("refuses a base listed twice", () => {
    expect(parseItemBases({ items: [{ item: "a" }, { item: "a" }] }).errors).toEqual(["bases.items[1].item: 'a' is listed twice"]);
  });

  // Bug caught: an entry's armour magic dropped when read, or a value the rules do not know accepted.
  it("reads what an entry does to its base's armour, and refuses what it does not know", () => {
    const mithral = { armor: { no_stealth_disadvantage: true, no_strength: true, dex: 1 } };
    expect(parseItemMechanics(mithral)).toEqual({ value: mithral, errors: [] });
    expect(parseItemMechanics({ armor: { no_strength: false, dex: 0, weight: 1 } }).errors).toEqual([
      "mechanics.armor.weight: unknown key",
      "mechanics.armor.no_strength: expected true, or leave it out",
      "mechanics.armor.dex: expected a whole number from 1 to 10",
    ]);
    expect(parseItemMechanics({ armor: 1 }).errors).toEqual(["mechanics.armor: expected an object"]);
    expect(parseItemMechanics({ weapon: { extra: [{ label: "x", dice: "1", not_against: ["Undead"] }] } }).errors).toEqual([`mechanics.weapon.extra[0].not_against: expected creature types (${MONSTER_TYPES.join(", ")})`]);
  });

  // Bug caught: an empty list parsed as valid and an entry with no base to choose was saved, which the database check then refused with no reason shown.
  it("refuses an empty list", () => {
    expect(parseItemBases({ items: [] }).errors).toEqual(["bases.items: expected a list with at least one base"]);
  });

  // Bug caught: a held reference (`entry@base`) listed as a base would nest an entry inside an entry.
  it("refuses a base that is itself a reference", () => {
    expect(parseItemBases({ items: [{ item: "a@b" }] }).errors).toEqual(["bases.items[0].item: expected a library item id"]);
  });

  // Bug caught: a name pattern without the placeholder named every held item the same.
  it("refuses a name pattern that cannot place the base's name", () => {
    expect(parseItemBases({ name: "Wounding", items: [{ item: "a" }] }).errors).toEqual(["bases.name: expected text containing {base}, or leave it out"]);
  });

  it("refuses unknown keys, bad pictures and bad focal points, and keeps nothing", () => {
    const r = parseItemBases({ items: [{ item: "a", image: "x", image_url: "", focal_point: { x: 120, y: 1 } }], extra: 1 });
    expect(r.value).toBeNull();
    expect(r.errors).toEqual([
      "bases.extra: unknown key",
      "bases.items[0].image: unknown key",
      "bases.items[0].image_url: expected an address, or leave it out",
      "bases.items[0].focal_point: expected x and y as percentages from 0 to 100",
    ]);
  });

  it("refuses what is not an object", () => {
    expect(parseItemBases([]).errors).toEqual(["bases: expected an object or null"]);
  });
});
