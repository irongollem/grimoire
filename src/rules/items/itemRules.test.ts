import { MONSTER_TYPES } from "../../types/monster.types";
import { describe, expect, it } from "vitest";
import { formatItemRecharge, formatItemRecharged, itemRechargeProblem, itemSpellIds, parseItemArmor, parseItemBases, parseItemMechanics, parseItemRecharge } from "./itemRules";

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

describe("mechanics.spells", () => {
  // Bug: a wand whose spell list is dropped on read casts nothing, or one with a bad entry keeps casting a spell that costs "banana" charges.
  it("reads a spell with its cost and the level it is cast at", () => {
    const spells = [{ spell_id: "srd_fireball", cost: 3, level: 5 }, { spell_id: "0a1b2c3d", cost: 0 }];
    expect(parseItemMechanics({ spells })).toEqual({ value: { spells }, errors: [] });
  });

  it.each([
    ["a missing id", { cost: 1 }, "spell_id"],
    ["an empty id", { spell_id: " ", cost: 1 }, "spell_id"],
    ["a fractional cost", { spell_id: "a", cost: 1.5 }, "cost"],
    ["a negative cost", { spell_id: "a", cost: -1 }, "cost"],
    ["no cost", { spell_id: "a" }, "cost"],
    ["a level above 9", { spell_id: "a", cost: 1, level: 10 }, "level"],
    ["an unknown key", { spell_id: "a", cost: 1, slots: 2 }, "slots"],
    // Bug: "upcast": false or "yes" read as a wand that cannot upcast (or one that can), silently.
    ["an upcast that is not true", { spell_id: "a", cost: 1, upcast: false }, "upcast"],
    ["an upcast written as text", { spell_id: "a", cost: 1, upcast: "yes" }, "upcast"],
  ])("refuses %s, naming the field, and keeps nothing", (_, entry, field) => {
    const parsed = parseItemMechanics({ spells: [{ spell_id: "ok", cost: 1 }, entry] });
    expect(parsed.value).toEqual({});
    expect(parsed.errors.join(" ")).toContain(field);
  });

  // Bug: the upcast flag dropped on read, so a Wand of Fireballs can never take extra charges.
  it("keeps upcast: true on an entry", () => {
    const spells = [{ spell_id: "srd_fireball", cost: 1, level: 3, upcast: true }];
    expect(parseItemMechanics({ spells })).toEqual({ value: { spells }, errors: [] });
  });

  it("refuses spells that are not a list", () => {
    expect(parseItemMechanics({ spells: "fireball" }).errors).toEqual(["mechanics.spells: expected a list"]);
  });

  // Bug: a spell listed twice showing as two rows in the sheet and two fetches.
  it("lists each spell id once", () => {
    expect(itemSpellIds({ spells: [{ spell_id: "a", cost: 1 }, { spell_id: "b", cost: 2 }, { spell_id: "a", cost: 3 }] })).toEqual(["a", "b"]);
    expect(itemSpellIds({})).toEqual([]);
    expect(itemSpellIds(null)).toEqual([]);
  });
});

describe("parseItemRecharge", () => {
  // Bug: a recharge that reads as nothing, so the wand never comes back.
  it.each([
    [{ when: "dawn", regain: "1d6+1" }],
    [{ when: "long_rest", regain: "all", destroy_on_last: true }],
    [{ when: "dusk", regain: "3" }],
    [{ when: "short_rest", regain: "2d4-1" }],
  ])("reads %j whole", (value) => {
    expect(parseItemRecharge(value)).toEqual(value);
  });

  // Bug: "1d4 at dusk" typed into the amount box saved as an amount, so the app rolled nothing.
  it.each([
    ["no time", { regain: "all" }],
    ["a time that is not one", { when: "midnight", regain: "all" }],
    ["words for the amount", { when: "dawn", regain: "1d4 charges" }],
    ["an empty amount", { when: "dawn", regain: "" }],
    ["a number for the amount", { when: "dawn", regain: 3 }],
    ["destroy_on_last false", { when: "dawn", regain: "all", destroy_on_last: false }],
    ["an unknown key", { when: "dawn", regain: "all", extra: 1 }],
    ["text", "dawn"],
    ["null", null],
  ])("refuses %s", (_, value) => {
    expect(parseItemRecharge(value)).toBeNull();
  });

  it("says why an edit cannot be saved only when there is one", () => {
    expect(itemRechargeProblem(null)).toBeNull();
    expect(itemRechargeProblem({ when: "dawn", regain: "1d6" })).toBeNull();
    expect(itemRechargeProblem({ when: "dawn", regain: "lots" })).toMatch(/dice/);
  });
});

describe("formatItemRecharge", () => {
  // Bug: three screens wording the same recharge three ways.
  it.each([
    [{ when: "dawn", regain: "1d6+1" }, "Regains 1d6+1 at dawn"],
    [{ when: "long_rest", regain: "all" }, "Regains all on a long rest"],
    [{ when: "short_rest", regain: "2" }, "Regains 2 on a short rest"],
    [{ when: "dusk", regain: "1d4", destroy_on_last: true }, "Regains 1d4 at dusk, and may be destroyed on the last charge"],
  ] as const)("writes %j as %s", (recharge, text) => {
    expect(formatItemRecharge(recharge)).toBe(text);
  });
});

describe("parseItemsRecharged", () => {
  // Bug caught: a malformed row from the rpc rendering as "undefined: +undefined charges".
  // Bug caught: a flask back at its maximum read "+3 charges (3 left)" instead of saying it is full.
  it("formatItemRecharged says full once an item is back at its maximum", () => {
    expect(formatItemRecharged({ id: "f", name: "Breath Flask", regained: 3, left: 3, max: 3 })).toBe("Breath Flask: full");
    expect(formatItemRecharged({ id: "w", name: "Wand", regained: 4, left: 6, max: 7 })).toBe("Wand: +4 charges (6 left)");
  });

  it("keeps the rows that read whole and drops the rest", async () => {
    const { parseItemsRecharged } = await import("./itemRules");
    expect(parseItemsRecharged({ items_recharged: [{ id: "a", name: "Wand", regained: 2, left: 5, max: 7 }, { id: "b", name: "Rod", regained: "x", left: 1 }, null] })).toEqual([{ id: "a", name: "Wand", regained: 2, left: 5, max: 7 }]);
    expect(parseItemsRecharged(undefined)).toEqual([]);
    expect(parseItemsRecharged({})).toEqual([]);
  });
});
