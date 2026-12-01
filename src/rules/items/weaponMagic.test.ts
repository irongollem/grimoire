import { describe, expect, it } from "vitest";
import { automaticExtra, choiceExtras, NO_WEAPON_BONUSES, weaponMagicOf, withAmmunition } from "./weaponMagic.ts";
import type { WeaponMagic } from "../../types/itemRules.types.ts";

const item = (weapon: WeaponMagic | undefined, requiresAttunement = false) => ({ mechanics: weapon === undefined ? {} : { weapon }, requires_attunement: requiresAttunement });
const known = { is_identified: true, is_attuned: false };

describe("weaponMagicOf", () => {
  // Bug caught: a weapon the bearer has not identified giving its bonus (DMG 2014 "Identifying a Magic Item": its properties are unknown until studied).
  it("gives nothing while the weapon is unidentified", () => {
    expect(weaponMagicOf(item({ attack: 1, damage: 1, magical: true }), { is_identified: false, is_attuned: false })).toEqual(NO_WEAPON_BONUSES);
  });

  // DMG 2014 "Attunement": the benefits need it, but the damage of a weapon that needs it is magical whoever holds it. Bug caught: an unattuned +2 sword still giving +2.
  it("gives only magical damage while an attunement is missing", () => {
    expect(weaponMagicOf(item({ attack: 2, damage: 2, magical: true, extra: [{ label: "x", dice: "1d6" }] }, true), known)).toEqual({ ...NO_WEAPON_BONUSES, magical: true });
    expect(weaponMagicOf(item({ attack: 2, damage: 2, magical: true }, true), { is_identified: true, is_attuned: true })).toMatchObject({ attack: 2, damage: 2, magical: true });
  });

  // Bug caught: an item with no weapon magic (a plain sword) read as magical, or a missing crit_from as 0.
  it("reads a plain weapon as none and a missing crit range as 20", () => {
    expect(weaponMagicOf(item(undefined), known)).toEqual(NO_WEAPON_BONUSES);
    expect(weaponMagicOf(item({ crit_from: 19 }), known).critFrom).toBe(19);
    expect(weaponMagicOf(item({ attack: 1 }), known).critFrom).toBe(20);
    expect(weaponMagicOf(null, known)).toEqual(NO_WEAPON_BONUSES);
  });
});

describe("withAmmunition", () => {
  // Bug caught: a +1 arrow replacing the bow's +1 instead of adding to it, or the wider critical range lost.
  it("adds the bonuses, keeps either's magical damage and the wider critical range", () => {
    const bow = { ...NO_WEAPON_BONUSES, attack: 1, damage: 1, critFrom: 19 };
    const arrow = { ...NO_WEAPON_BONUSES, attack: 1, damage: 1, magical: true };
    expect(withAmmunition(bow, arrow)).toEqual({ attack: 2, damage: 2, magical: true, critFrom: 19, extra: [] });
  });
});

describe("the extras a hit adds", () => {
  const extra = [
    { label: "Flames", dice: "2d6", type: "fire" as const, choice: true as const },
    { label: "Slayer", dice: "1d6", against: ["dragon"] },
    { label: "Vicious", dice: "2d6", on: "natural_20" as const },
    { label: "Plain", dice: "1" },
  ];

  // Bug caught: a choice extra added by itself, a limited extra added to an unknown kind, or a natural 20 extra added to a 19.
  it("adds by itself only what is not a choice and applies to this hit", () => {
    expect(automaticExtra(extra, { targetKind: null, natural: 12 }, "slashing")).toEqual([{ dice: "1", type: "slashing" }]);
    expect(automaticExtra(extra, { targetKind: "dragon", natural: 12 }, "slashing").map((p) => p.dice)).toEqual(["1d6", "1"]);
    expect(automaticExtra(extra, { targetKind: "beast", natural: 20 }, "slashing").map((p) => p.dice)).toEqual(["2d6", "1"]);
    expect(automaticExtra(extra, { targetKind: null, natural: null }, "slashing").map((p) => p.dice)).toEqual(["1"]);
  });

  // RULE Sword of Life Stealing (SRD): not a construct or an undead. Bug caught: the extra taken by one of those, or withheld from a creature whose type is not known.
  it("leaves out the creatures it does not work on", () => {
    const steal = [{ label: "Life stealing", dice: "15", not_against: ["construct", "undead"] }];
    const taken = (targetKind: string | null) => automaticExtra(steal, { targetKind, natural: 12 }, "slashing").length;
    expect([taken("undead"), taken("giant"), taken(null)]).toEqual([0, 1, 1]);
  });

  // Bug caught: the choices offered for a creature they cannot apply to, or the offered die typed with the wrong damage type.
  it("offers a choice extra with its own type, falling back to the weapon's", () => {
    expect(choiceExtras(extra, { targetKind: null, natural: 3 }, "slashing")).toEqual([{ label: "Flames", part: { dice: "2d6", type: "fire" } }]);
    expect(choiceExtras([{ label: "Glow", dice: "1d4", choice: true }], { targetKind: null, natural: 3 }, "piercing")[0].part.type).toBe("piercing");
    expect(choiceExtras([{ label: "Slay", dice: "1d4", choice: true, against: ["undead"] }], { targetKind: "beast", natural: 3 }, "piercing")).toEqual([]);
  });
});

describe("weaponMagicOf on a player's projection", () => {
  // Bug caught: reading `mechanics.weapon` before asking whether the bearer knows the item threw on an unidentified sword, and the combat tab with it.
  it("asks whether the item is identified before reading its magic", () => {
    const hidden = { requires_attunement: false } as unknown as Parameters<typeof weaponMagicOf>[0];
    expect(weaponMagicOf(hidden, { is_identified: false, is_attuned: false })).toEqual(NO_WEAPON_BONUSES);
  });
});
