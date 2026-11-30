import { describe, expect, it } from "vitest";
import { parseItemArmor, parseItemMechanics } from "./itemRules";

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
});
