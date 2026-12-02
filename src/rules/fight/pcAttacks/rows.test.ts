import { describe, expect, it } from "vitest";
import { offhandAbilityDamageOf, parseWeaponRange, pcAttackRowsOf, type PcAttackRowsInput } from "./rows";
import { NO_WEAPON_BONUSES } from "../../items/weaponMagic.ts";
import { inventoryItemRef } from "../../../lib/itemRef.ts";
import type { Item } from "@/types/item.types";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { PartyMember } from "@/types/party.types";


function member(scores: { str: number; dex: number }, extra: Partial<PartyMember> = {}): PartyMember {
  return { id: "m1", name: "Tamsin", level: 1, proficiency_bonus: 2, custom_attacks: [], ...scores, ...extra } as unknown as PartyMember;
}

function weapon(id: string, name: string, properties: string[], dice: string, extra: Partial<Item> = {}): Item {
  return {
    id, name, item_type: "weapon", properties, tags: [], subtype: null, charges: null, weapon_range: null,
    damage_rolls: [{ dice, type: "piercing" }], mechanics: {}, requires_attunement: false, ...extra,
  } as unknown as Item;
}

function hold(id: string, itemId: string | null, name: string, extra: Partial<PartyInventoryItem> = {}): PartyInventoryItem {
  return { id, item_id: itemId, library_item_id: null, name, quantity: 1, carried_by: "m1", slot: "main_hand", is_identified: true, is_attuned: false, ...extra } as unknown as PartyInventoryItem;
}

function setup(m: PartyMember, held: PartyInventoryItem[], defs: Item[], options: { profBonus?: number; ammoFor?: PcAttackRowsInput["ammoFor"]; offhandAbilityDamage?: boolean } = {}) {
  const byId = new Map(defs.map((d) => [d.id, d]));
  return pcAttackRowsOf({
    member: m,
    scores: { str: m.str, dex: m.dex },
    inventory: held.filter((i) => i.carried_by === m.id),
    itemOf: (inv) => {
      const ref = inventoryItemRef(inv);
      return ref === null ? undefined : byId.get(ref);
    },
    ammoFor: () => null,
    ...options,
  });
}

describe("pcAttackRowsOf", () => {
  // SRD 5.1 "Weapons": finesse lets you use the higher of Strength and Dexterity for attack and damage.
  // Bug caught: a finesse weapon always rolled with Strength.
  it("uses Dexterity for a finesse weapon when it is the better score", () => {
    const rows = setup(member({ str: 10, dex: 16 }), [hold("i1", "rapier", "Rapier")], [weapon("rapier", "Rapier", ["finesse"], "1d8")]);
    const rapier = rows.melee.find((r) => r.name === "Rapier");
    // Dex 16 is +3; proficiency +2 makes the to-hit +5.
    expect(rapier?.attackBonus).toBe(5);
    expect(rapier?.damageDice).toBe("1d8+3");
    // The damage-rider picker reads which score the weapon uses. Bug caught: a finesse weapon always marked as Strength.
    expect(rapier?.shape).toMatchObject({ finesse: true, usesStrength: false });
    const strong = setup(member({ str: 16, dex: 10 }), [hold("i1", "rapier", "Rapier")], [weapon("rapier", "Rapier", ["finesse"], "1d8")]);
    expect(strong.melee.find((r) => r.name === "Rapier")?.shape).toMatchObject({ usesStrength: true });
  });

  // Bug caught live (17 Nov 2026): Rosie held a rapier and a longbow from the shared library and could only punch.
  // A carried row names a library item by `library_item_id`, with no campaign `item_id`, and those were skipped.
  it("lists a held weapon that comes from the library, in melee and at range", () => {
    const rows = setup(
      member({ str: 10, dex: 16 }),
      [
        hold("i1", null, "Rapier", { library_item_id: "srd_srd_rapier" }),
        hold("i2", null, "Longbow", { library_item_id: "srd_srd_longbow", slot: "off_hand" }),
      ],
      [weapon("srd_srd_rapier", "Rapier", ["finesse"], "1d8"), weapon("srd_srd_longbow", "Longbow", ["ammunition", "two-handed"], "1d8", { weapon_range: "150/600" })],
    );
    expect(rows.melee.map((r) => r.name)).toContain("Rapier");
    expect(rows.ranged.map((r) => r.name)).toContain("Longbow");
  });

  // PHB 2014 ch. 9 "Long Range". Bug caught: a bow's row carrying no range, so the browser could never tell a shot is
  // beyond its normal range.
  it("carries a held bow's normal and long range on its row", () => {
    const rows = setup(
      member({ str: 10, dex: 16 }),
      [hold("i2", null, "Longbow", { library_item_id: "srd_srd_longbow", slot: "off_hand" })],
      [weapon("srd_srd_longbow", "Longbow", ["ammunition", "two-handed"], "1d8", { weapon_range: "150/600" })],
    );
    expect(rows.ranged[0]?.range).toEqual({ normal: 150, long: 600 });
  });

  it("reads a weapon's range from the text and claims none from text that names no distance", () => {
    // Bug caught: "30 ft." read as a pair or as nothing, and "" read as 0 feet (everything long range).
    expect(parseWeaponRange("80/320 ft.")).toEqual({ normal: 80, long: 320 });
    expect(parseWeaponRange("30 ft.")).toEqual({ normal: 30 });
    expect(parseWeaponRange("")).toBeNull();
    expect(parseWeaponRange(null)).toBeNull();
    expect(parseWeaponRange("thrown")).toBeNull();
  });

  // SRD 5.1 "Weapons": only finesse and ranged weapons use Dexterity; a plain melee weapon uses Strength.
  // Bug caught: any weapon taking the better of the two scores.
  it("keeps Strength for a melee weapon with no finesse even when Dexterity is higher", () => {
    const rows = setup(member({ str: 10, dex: 16 }), [hold("i1", "club", "Club")], [weapon("club", "Club", [], "1d4")]);
    const club = rows.melee.find((r) => r.name === "Club");
    // Str 10 is +0; proficiency +2.
    expect(club?.attackBonus).toBe(2);
    expect(club?.damageDice).toBe("1d4+0");
  });

  // SRD 5.1 "Unarmed Strike": 1 + Strength modifier bludgeoning, and you are proficient with it.
  // Bug caught: proficiency dropped from the unarmed to-hit, or the damage ignoring Strength.
  it("lists an unarmed strike with proficiency and 1 + Strength damage when nothing is held", () => {
    const rows = setup(member({ str: 16, dex: 10 }), [], []);
    const unarmed = rows.melee.find((r) => r.key === "unarmed");
    expect(unarmed?.attackBonus).toBe(5); // +3 Str, +2 proficiency
    expect(unarmed?.damageFixed).toBe("4 bludgeoning"); // 1 + 3
  });

  // SRD 5.1 "Improvised Weapons": no proficiency bonus.
  // Bug caught: proficiency added to an improvised weapon.
  it("gives the improvised weapon no proficiency bonus", () => {
    const rows = setup(member({ str: 10, dex: 14 }), [], []);
    const improvised = rows.melee.find((r) => r.key === "improvised");
    expect(improvised?.attackBonus).toBe(2); // best of Str +0 and Dex +2, nothing added
    expect(improvised?.damageDice).toBe("1d4+2");
  });

  // The proficiency bonus comes from the caller when it passes one, so the runner and the sheet cannot disagree.
  // Bug caught: the option ignored and the level's bonus used instead.
  it("adds the proficiency bonus the caller passes, not the level's", () => {
    const rows = setup(member({ str: 10, dex: 10 }), [], [], { profBonus: 4 });
    expect(rows.melee.find((r) => r.key === "unarmed")?.attackBonus).toBe(4);
  });

  // SRD 5.1 "Weapons": a ranged weapon with the ammunition property uses Dexterity.
  // Bug caught: a bow rolling with Strength, or an ammunition weapon appearing in the melee list.
  it("puts an ammunition weapon in the ranged group with Dexterity, not in melee", () => {
    const bow = weapon("bow", "Shortbow", ["ammunition"], "1d6", { subtype: "shortbow" });
    const rows = setup(member({ str: 16, dex: 12 }), [hold("i1", "bow", "Shortbow")], [bow]);
    expect(rows.melee.some((r) => r.name === "Shortbow")).toBe(false);
    expect(rows.ranged).toHaveLength(1);
    expect(rows.ranged[0].attackBonus).toBe(3); // Dex 12 is +1, proficiency +2
    expect(rows.ranged[0].ammoTag).toBe("arrow");
  });

  // SRD 5.1 "Weapons": a weapon with the thrown property can be hurled.
  // Bug caught: a javelin missing from the thrown group, or a plain sword listed there.
  it("lists a thrown weapon in the thrown group and a non-thrown one not", () => {
    const javelin = weapon("jav", "Javelin", ["thrown"], "1d6");
    const sword = weapon("sw", "Greatsword", ["heavy"], "2d6");
    const rows = setup(member({ str: 14, dex: 10 }), [hold("i1", "jav", "Javelin"), hold("i2", "sw", "Greatsword", { slot: "off_hand" })], [javelin, sword]);
    expect(rows.thrown.map((r) => r.name)).toEqual(["Javelin"]);
    expect(rows.thrown[0].weaponInvId).toBe("i1");
  });

  // Only what is in the hands can attack; packed and other characters' weapons must not leak in.
  // Bug caught: the slot or carrier filter dropped.
  it("ignores weapons that are not held by this member", () => {
    const sword = weapon("sw", "Longsword", [], "1d8");
    const rows = setup(
      member({ str: 10, dex: 10 }),
      [hold("i1", "sw", "Longsword", { slot: null }), hold("i2", "sw", "Longsword", { carried_by: "someone-else" })],
      [sword],
    );
    expect(rows.melee.map((r) => r.key)).toEqual(["unarmed", "improvised"]);
  });

  // A custom attack with no bonus stays null so nothing rolls it as +0.
  it("carries a custom attack's missing to-hit bonus as null", () => {
    const m = member({ str: 10, dex: 10 }, { custom_attacks: [{ id: "c1", name: "Frost Breath", attack_bonus: null, damage: "6d6", damage_type: "cold" }] });
    const rows = setup(m, [], []);
    expect(rows.custom[0].attackBonus).toBeNull();
    expect(rows.custom[0].customDamage).toBe("6d6");
  });

  // Bug caught: the attack rows read the stored Strength, so a Belt of Giant Strength never reached an attack's modifier.
  it("reads the scores in effect, not the member's stored ones: a club at Strength 20 is +5, whatever the row holds", () => {
    const m = member({ str: 10, dex: 10 });
    const rows = pcAttackRowsOf({ member: m, scores: { str: 20, dex: 10 }, inventory: [hold("i1", "club", "Club")], itemOf: () => weapon("club", "Club", [], "1d4"), ammoFor: () => null });
    const club = rows.melee.find((r) => r.name === "Club");
    expect(club?.attackBonus).toBe(5 + 2);
    expect(club?.damageDice).toBe("1d4+5");
  });

  // The server's sheet row holds no level and no custom attacks. Bug caught: the rules reading `level` or
  // `custom_attacks` unguarded and throwing for the one caller the module was made pure for.
  it("works from a sheet row that carries no level and no custom attacks", () => {
    const rows = pcAttackRowsOf({ member: { proficiency_bonus: 3 }, scores: { str: 10, dex: 10 }, inventory: [], itemOf: () => undefined, ammoFor: () => null });
    expect(rows.custom).toEqual([]);
    expect(rows.melee.find((r) => r.key === "unarmed")?.attackBonus).toBe(3);
  });

  describe("carriedWeapons", () => {
    const defs = [weapon("rapier", "Rapier", ["finesse"], "1d8"), weapon("bow", "Longbow", ["ammunition"], "1d8"), { id: "rope", name: "Rope", item_type: "gear", properties: [], tags: [], mechanics: {} } as unknown as Item];

    // Bug caught live: Rosie carried a longbow and had no way to use it, so the list was empty for a carried, unheld weapon.
    it("lists a weapon in the pack that is not held", () => {
      const rows = setup(member({ str: 10, dex: 10 }), [hold("i1", "rapier", "Rapier"), hold("i2", "bow", "Longbow", { slot: null, location: "backpack" })], defs);
      expect(rows.carriedWeapons).toEqual([{ id: "i2", name: "Longbow" }]);
    });

    // Bug caught: a held weapon offered to be drawn.
    it("does not offer a weapon already in either hand", () => {
      const rows = setup(member({ str: 10, dex: 10 }), [hold("i1", "rapier", "Rapier"), hold("i2", "bow", "Longbow", { slot: "off_hand" })], defs);
      expect(rows.carriedWeapons).toEqual([]);
    });

    // Bug caught: a non-weapon in the pack offered as a weapon.
    it("does not offer a non-weapon or another character's weapon", () => {
      const rows = setup(member({ str: 10, dex: 10 }), [hold("i3", "rope", "Rope", { slot: null }), hold("i4", "bow", "Longbow", { slot: null, carried_by: "someone-else" })], defs);
      expect(rows.carriedWeapons).toEqual([]);
    });
  });
});

describe("a weapon's own magic in the rows (#1359)", () => {
  const ident = { is_identified: true, is_attuned: false };
  const sword = weapon("sw", "Longsword +1", [], "1d8", { mechanics: { weapon: { attack: 1, damage: 1, magical: true } } as Item["mechanics"] });
  const m = member({ str: 16, dex: 10 });

  // Bug caught: a +1 sword listed with the plain numbers (the magic never reached the row, so the fight rolled +5 and 1d8+3).
  it("puts a melee weapon's bonus in its attack and damage and carries the magic on the row", () => {
    const row = setup(m, [hold("i1", "sw", "Longsword +1", ident)], [sword]).melee.find((r) => r.name === "Longsword +1");
    expect(row?.attackBonus).toBe(6); // +3 Str, +2 proficiency, +1
    expect(row?.damageDice).toBe("1d8+4");
    expect(row?.modifier).toBe(4);
    expect(row?.magic).toMatchObject({ attack: 1, damage: 1, magical: true });
  });

  // Bug caught: an unidentified weapon giving its bonus to someone who does not know what it is.
  it("gives nothing while the weapon is unidentified", () => {
    const row = setup(m, [hold("i1", "sw", "Longsword +1", { is_identified: false, is_attuned: false })], [sword]).melee.find((r) => r.name === "Longsword +1");
    expect(row?.attackBonus).toBe(5);
    expect(row?.magic).toEqual(NO_WEAPON_BONUSES);
  });

  // Bug caught: the thrown row built from the plain numbers, so a thrown +1 dagger lost its bonus.
  it("gives a thrown weapon's row its bonus too", () => {
    const dagger = weapon("dg", "Dagger +1", ["thrown", "finesse"], "1d4", { mechanics: { weapon: { attack: 1, damage: 1 } } as Item["mechanics"] });
    const row = setup(member({ str: 10, dex: 16 }), [hold("i1", "dg", "Dagger +1", ident)], [dagger]).thrown[0];
    expect(row.attackBonus).toBe(6); // +3 Dex, +2, +1
    expect(row.damageDice).toBe("1d4+4");
    expect(row.magic.damage).toBe(1);
  });

  // Bug caught: the stack a shot draws from not adding its own +1 to a plain bow (or the bow's own bonus dropped).
  it("adds the fired piece's magic to a ranged row, and the bow's own", () => {
    const bow = weapon("bow", "Longbow +1", ["ammunition"], "1d8", { mechanics: { weapon: { attack: 1, damage: 1 } } as Item["mechanics"] });
    const arrow = { id: "arr", name: "Arrow +1", item_type: "gear", properties: [], tags: ["arrow"], requires_attunement: false, mechanics: { weapon: { attack: 1, damage: 1, magical: true } } } as unknown as Item;
    const stack = hold("a1", "arr", "Arrow +1", { ...ident, slot: null, location: "backpack" });
    const rows = setup(member({ str: 10, dex: 14 }), [hold("i1", "bow", "Longbow +1", ident), stack], [bow, arrow], { ammoFor: () => stack });
    const row = rows.ranged[0];
    expect(row.attackBonus).toBe(6); // +2 Dex, +2 proficiency, +1 bow, +1 arrow
    expect(row.damageDice).toBe("1d8+4");
    expect(row.magic.magical).toBe(true);
  });

  // Bug caught: magic read from an empty quiver (no stack drawn) or invented for the unarmed strike and custom attacks.
  it("gives unarmed, improvised and custom attacks none", () => {
    const rows = setup(member({ str: 10, dex: 10 }, { custom_attacks: [{ id: "c", name: "Bite", attack_bonus: 4, damage: "1d6", damage_type: "piercing" }] }), [], []);
    expect(rows.melee.map((r) => r.magic)).toEqual([NO_WEAPON_BONUSES, NO_WEAPON_BONUSES]);
    expect(rows.custom[0].magic).toEqual(NO_WEAPON_BONUSES);
  });

  describe("grip", () => {
    const longsword = weapon("ls", "Longsword", ["versatile"], "1d8", { versatile_damage: "1d10" } as Partial<Item>);
    const dagger = weapon("dg", "Dagger", ["finesse", "light", "thrown"], "1d4");
    const shield = { id: "sh", name: "Shield", item_type: "shield", properties: [], tags: [], mechanics: {}, requires_attunement: false } as unknown as Item;
    const grips = (rows: ReturnType<typeof setup>, key: string) => {
      const shape = [...rows.melee, ...rows.thrown, ...rows.ranged].find((r) => r.key === key)?.shape;
      return shape?.kind === "weapon" ? { hands: shape.hands, otherWeapon: shape.otherWeapon } : null;
    };

    // RULE versatile (PHB 2014 "Weapons: Versatile"): two hands deal the damage in parentheses. Bug caught: no second row for the two-handed grip.
    it("offers a second row for a versatile weapon with nothing else held, with its own key and the two-handed die", () => {
      const rows = setup(member({ str: 16, dex: 10 }), [hold("i1", "ls", "Longsword")], [longsword]);
      const two = rows.melee.find((r) => r.key === "melee:i1:two");
      expect(two).toMatchObject({ name: "Longsword (two hands)", baseDice: "1d10", damageDice: "1d10+3", weaponInvId: "i1" });
      expect(grips(rows, "melee:i1")).toEqual({ hands: 1, otherWeapon: false });
      expect(grips(rows, "melee:i1:two")).toEqual({ hands: 2, otherWeapon: false });
    });
    // Bug caught: the two-handed row offered with a shield or a weapon in the other hand (both hands are not free).
    it("offers no two-handed row while the other hand holds a shield or a weapon, and a shield does not count as a weapon", () => {
      const withShield = setup(member({ str: 16, dex: 10 }), [hold("i1", "ls", "Longsword"), hold("i2", "sh", "Shield", { slot: "off_hand" })], [longsword, shield]);
      expect(withShield.melee.some((r) => r.key === "melee:i1:two")).toBe(false);
      expect(grips(withShield, "melee:i1")).toEqual({ hands: 1, otherWeapon: false });
      const withDagger = setup(member({ str: 16, dex: 10 }), [hold("i1", "ls", "Longsword"), hold("i2", "dg", "Dagger", { slot: "off_hand" })], [longsword, dagger]);
      expect(withDagger.melee.some((r) => r.key === "melee:i1:two")).toBe(false);
      expect(grips(withDagger, "melee:i1")).toEqual({ hands: 1, otherWeapon: true });
      expect(grips(withDagger, "melee:i2")).toEqual({ hands: 1, otherWeapon: true });
      // The thrown row of a dagger is the same weapon in the same grip.
      expect(grips(withDagger, "i2")).toEqual({ hands: 1, otherWeapon: true });
    });
    // RULE two-handed (PHB 2014 "Weapons: Two-Handed"). Bug caught: a greatsword or a longbow read as a one-handed weapon.
    it("reads a two-handed weapon as held in two hands, melee or ranged", () => {
      const greatsword = weapon("gs", "Greatsword", ["heavy", "two-handed"], "2d6");
      const longbow = weapon("lb", "Longbow", ["ammunition", "heavy", "two-handed"], "1d8", { weapon_range: "150/600" });
      const rows = setup(member({ str: 16, dex: 14 }), [hold("i1", "gs", "Greatsword"), hold("i2", "lb", "Longbow", { slot: "off_hand" })], [greatsword, longbow]);
      expect(grips(rows, "melee:i1")?.hands).toBe(2);
      expect(grips(rows, "i2")?.hands).toBe(2);
    });
    // Bug caught: a custom-named item in a weapon hand vanishing from the attacks (the combat tab shows it as an improvised 1d4).
    it("lists a custom-named item in a weapon hand as an improvised weapon, and nothing for a reference that does not resolve", () => {
      const rows = setup(member({ str: 16, dex: 10 }), [hold("c1", null, "Table leg"), hold("l1", null, "Ghost", { library_item_id: "gone", slot: "off_hand" })], []);
      expect(rows.melee.find((r) => r.key === "melee:c1")).toMatchObject({ name: "Table leg", baseDice: "1d4", damageDice: "1d4+3", attackBonus: 5, damageType: "bludgeoning" });
      expect(rows.melee.some((r) => r.name === "Ghost")).toBe(false);
    });
  });

  describe("two-weapon fighting", () => {
    const shortsword = weapon("ss", "Shortsword", ["finesse", "light"], "1d6");
    const dagger = weapon("dg", "Dagger", ["finesse", "light", "thrown"], "1d4", { mastery: "nick" } as Partial<Item>);
    const longsword = weapon("ls", "Longsword", [], "1d8");
    const both = [hold("i1", "ss", "Shortsword"), hold("i2", "dg", "Dagger", { slot: "off_hand" })];
    const offhand = (rows: ReturnType<typeof setup>) => rows.melee.find((r) => r.key === "melee:i2:offhand");

    // RULE two-weapon fighting (PHB 2014 "Two-Weapon Fighting"; PHB 2024 "Light"): the off-hand attack does not add the ability modifier to damage unless it is negative.
    // Bug caught: the off-hand row adding its +3, or the row missing.
    it("offers the off-hand attack as a bonus action without the positive ability modifier", () => {
      const row = offhand(setup(member({ str: 10, dex: 16 }), both, [shortsword, dagger]));
      expect(row).toMatchObject({ name: "Dagger (off hand)", bonusAction: true, offHand: true, modifier: 0, damageDice: "1d4+0", attackBonus: 5, weaponInvId: "i2" });
      expect(row?.description).toContain("Bonus action");
      expect(row?.shape).toMatchObject({ hands: 1, otherWeapon: true });
    });
    // The style (an `offhand_damage` effect) gives the modifier back; a negative one is always paid (PHB 2014 "unless that modifier is negative").
    it("adds the modifier when the character holds the style, and always pays a negative one", () => {
      expect(offhand(setup(member({ str: 10, dex: 16 }), both, [shortsword, dagger], { offhandAbilityDamage: true }))?.modifier).toBe(3);
      expect(offhand(setup(member({ str: 8, dex: 8 }), both, [shortsword, dagger]))?.modifier).toBe(-1);
      expect(offhand(setup(member({ str: 8, dex: 8 }), both, [shortsword, dagger], { offhandAbilityDamage: true }))?.modifier).toBe(-1);
    });
    // RULE Two-Weapon Fighting (SRD 5.1): the style is held as a feature. Bug caught: the rows told by a feature name instead of the effect it carries.
    it("reads the style from the effect a held feature carries", () => {
      const held = [{ feature: { id: "x", name: "Homebrew style" }, mechanics: { passive: [{ kind: "offhand_damage" as const }] } }];
      expect(offhandAbilityDamageOf(held, "2014")).toBe(true);
      expect(offhandAbilityDamageOf([{ feature: { id: "two-weapon-fighting", name: "Two-Weapon Fighting" }, mechanics: {} }], "2014")).toBe(false);
    });
    // RULE Weapon Mastery (PHB 2024): by kind of weapon, stored under the mundane kind. Bug caught: a magic dagger (an entry on the dagger as its base) missed because only its own id was looked for.
    it("counts mastery of a weapon's kind for an entry on a base, and not another kind's", () => {
      const magicDagger = weapon("ft@dg", "Flame Dagger", ["finesse", "light"], "1d4", { mastery: "nick" } as Partial<Item>);
      const off = (masteries: string[]) => offhand(setup(member({ str: 10, dex: 16 }, { ruleset: "2024", weapon_masteries: masteries }), [both[0], hold("i2", "ft@dg", "Flame Dagger", { slot: "off_hand" })], [shortsword, magicDagger]))?.bonusAction;
      expect(off(["dg"])).toBeUndefined();
      expect(off(["rapier"])).toBe(true);
    });
    // Bug caught: a magic bonus to damage lost on the off-hand attack (the rule removes the ability modifier only).
    it("keeps the weapon's magic damage on the off-hand attack", () => {
      const magic = weapon("dg", "Dagger +2", ["finesse", "light"], "1d4", { mechanics: { weapon: { damage: 2 } } as Item["mechanics"] });
      expect(offhand(setup(member({ str: 10, dex: 16 }), both, [shortsword, magic]))?.modifier).toBe(2);
    });
    // Bug caught: the row offered for a heavier main weapon or one that is not light, which the rule does not allow.
    it("offers it only when both hands hold a light melee weapon", () => {
      expect(offhand(setup(member({ str: 10, dex: 16 }), [hold("i1", "ls", "Longsword"), both[1]], [longsword, dagger]))).toBeUndefined();
      expect(offhand(setup(member({ str: 10, dex: 16 }), [both[0], hold("i2", "ls", "Longsword", { slot: "off_hand" })], [shortsword, longsword]))).toBeUndefined();
      expect(offhand(setup(member({ str: 10, dex: 16 }), [both[1]], [dagger]))).toBeUndefined();
      // The plain row of the off-hand weapon stays: it can be the main attack.
      expect(setup(member({ str: 10, dex: 16 }), both, [shortsword, dagger]).melee.some((r) => r.key === "melee:i2")).toBe(true);
    });
    // RULE Nick (PHB 2024 "Mastery Properties"): the Light extra attack is made as part of the Attack action. Known only for a 2024 member with the mastery.
    it("says a Nick weapon's off-hand attack is part of the Attack action, only for a 2024 member with the mastery", () => {
      const nick = offhand(setup(member({ str: 10, dex: 16 }, { ruleset: "2024", weapon_masteries: ["dg"] }), both, [shortsword, dagger]));
      expect(nick?.description).toContain("Part of the Attack action");
      expect(nick?.bonusAction).toBeUndefined();
      expect(nick?.offHand).toBe(true);
      for (const m of [member({ str: 10, dex: 16 }, { ruleset: "2024", weapon_masteries: [] }), member({ str: 10, dex: 16 }, { ruleset: "2014", weapon_masteries: ["dg"] })]) {
        expect(offhand(setup(m, both, [shortsword, dagger]))?.bonusAction).toBe(true);
      }
    });
  });
});
