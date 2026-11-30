import { describe, it, expect } from "vitest";
import {
  armorAcFor,
  armorOfItem,
  calculateAc as calculateAcWith,
  describeAc,
  parseArmorClass,
  parseShieldAcBonus,
  wornGearByMember,
  type AcMember,
  type WornGear,
} from "@/rules/armorClass";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EngineCondition, EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import {
  BARBARIAN_UNARMORED_DEFENSE_EFFECT,
  DEFENSE_EFFECT,
  DRACONIC_RESILIENCE_2014_EFFECT,
  DRACONIC_RESILIENCE_2024_EFFECT,
  MONK_UNARMORED_DEFENSE_EFFECT,
} from "@/rules/features/catalogue/passives";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { grantedFeatures } from "@/rules/features/characterFeatures";
import type { ClassFeature } from "@/types/feature.types";
import type { InventorySlot, PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

function item(over: Partial<Item>): Item {
  return {
    id: "i1",
    user_id: "u1",
    name: "Item",
    item_type: "armor",
    subtype: null,
    rarity: "mundane",
    requires_attunement: false,
    armor_class: null,
    tags: [],
    description: "",
    ...over,
  } as Item;
}

const CHAIN_MAIL = item({ name: "Chain Mail", armor_class: "16", conceptual_key: "chain_mail" });
const LEATHER = item({ name: "Leather Armor", armor_class: "11 + Dex modifier", conceptual_key: "leather_armor" });
const HALF_PLATE = item({ name: "Half Plate Armor", armor_class: "15 + Dex modifier (max 2)" });
const SHIELD = item({ name: "Shield", item_type: "shield", armor_class: "2", conceptual_key: "shield" });

function worn(it: Item, slot: InventorySlot | null, attuned = false): WornGear {
  return { item: it, slot, attuned };
}

function member(over: Partial<AcMember> = {}): AcMember {
  return { id: "pm-1", ruleset: "2014", level: 5, proficiency_bonus: 3, class_choices: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...over };
}

/** A feature that holds one effect, as the engine reads a granted feature. */
const feature = (name: string, effect: PassiveEffect, classLevel = 1): EngineFeature => ({ feature: { id: name, name }, classLevel, mechanics: { passive: [effect] } });
const BARBARIAN = feature("Unarmored Defense", BARBARIAN_UNARMORED_DEFENSE_EFFECT);
const MONK = feature("Unarmored Defense", MONK_UNARMORED_DEFENSE_EFFECT);
const DEFENSE = feature("Defense", DEFENSE_EFFECT);
const MAGE_ARMOR: EngineCondition = { name: "Mage Armor" };

/** A plain character with no features and no conditions unless a test names them. */
const calculateAc = (m: AcMember, gear: WornGear[], features: readonly EngineFeature[] = [], conditions: readonly EngineCondition[] = []) =>
  calculateAcWith(m, gear, features, conditions);

describe("parseArmorClass", () => {
  it("returns null when there is no readable base", () => {
    expect(parseArmorClass(null)).toBeNull();
    expect(parseArmorClass("")).toBeNull();
    expect(parseArmorClass("special")).toBeNull();
  });

  it("reads heavy, light and medium armour", () => {
    expect(parseArmorClass("18")).toEqual({ base: 18, dex: "none", maxDex: null });
    expect(parseArmorClass("11 + Dex modifier")).toEqual({ base: 11, dex: "full", maxDex: null });
    expect(parseArmorClass("14 + Dex modifier (max 2)")).toEqual({ base: 14, dex: "capped", maxDex: 2 });
    expect(parseArmorClass("13 + DEX modifier (max 2)")).toEqual({ base: 13, dex: "capped", maxDex: 2 });
  });

  it("adds a magic bonus written before the base", () => {
    expect(parseArmorClass("+1 (12 + Dex modifier)")).toEqual({ base: 13, dex: "full", maxDex: null });
    expect(parseArmorClass("+2 (16)")).toEqual({ base: 18, dex: "none", maxDex: null });
  });

  it("reads the totals the library stores for +N armour", () => {
    expect(parseArmorClass("15 + Dex modifier (max 2)")).toEqual({ base: 15, dex: "capped", maxDex: 2 });
    expect(parseArmorClass("21")).toEqual({ base: 21, dex: "none", maxDex: null });
  });
});

describe("armorAcFor", () => {
  it("ignores Dex for heavy armour", () => {
    expect(armorAcFor({ base: 18, dex: "none", maxDex: null }, 8)).toBe(18);
  });
  it("applies full Dex to light armour, penalty included", () => {
    expect(armorAcFor({ base: 11, dex: "full", maxDex: null }, 14)).toBe(13);
    expect(armorAcFor({ base: 11, dex: "full", maxDex: null }, 8)).toBe(10);
    // PHB 2014 "Ability Scores and Modifiers": 9 is -1 (the modifier rounds down, not toward zero)
    expect(armorAcFor({ base: 11, dex: "full", maxDex: null }, 9)).toBe(10);
  });
  it("caps Dex for medium armour but keeps the penalty", () => {
    const hp = { base: 15, dex: "capped", maxDex: 2 } as const;
    expect(armorAcFor(hp, 20)).toBe(17);
    expect(armorAcFor(hp, 8)).toBe(14);
  });
});

describe("parseShieldAcBonus", () => {
  it("falls back to +2 when nothing is readable", () => {
    expect(parseShieldAcBonus(null)).toBe(2);
    expect(parseShieldAcBonus("n/a")).toBe(2);
  });
  it("reads plain and signed integers", () => {
    expect(parseShieldAcBonus("3")).toBe(3);
    expect(parseShieldAcBonus("+ 3")).toBe(3);
  });
});

describe("armorOfItem", () => {
  it("falls back to named armour when the library lists no AC", () => {
    expect(armorOfItem(item({ conceptual_key: "dwarven_plate" }))).toEqual({ base: 20, dex: "none", maxDex: null });
    expect(armorOfItem(item({ conceptual_key: "glamoured_studded_leather" }))?.base).toBe(13);
  });
  it("wears a Mithral or Armor of Resistance item as its base armour", () => {
    expect(armorOfItem(item({ conceptual_key: "mithral_armor_chain_mail" }))?.base).toBe(16);
    expect(armorOfItem(item({ conceptual_key: "armor_of_resistance_leather_armor" }))?.base).toBe(11);
    expect(armorOfItem(item({ conceptual_key: "armor_of_vulnerability_plate_armor" }))?.base).toBe(18);
  });
  it("returns null for armour it cannot read", () => {
    expect(armorOfItem(item({ conceptual_key: "armor_of_invulnerability" }))).toBeNull();
  });
});

describe("calculateAc: the base", () => {
  it("is 10 + Dex with nothing worn", () => {
    const r = calculateAc(member({ dex: 14 }), []);
    expect(r.total).toBe(12);
    expect(r.parts).toEqual([{ label: "Base", value: 10 }, { label: "Dexterity", value: 2 }]);
    expect(r.notes).toContain("Nothing is equipped in your Body slot.");
  });

  it("heavy armour ignores Dex; a shield in the off hand adds 2", () => {
    expect(calculateAc(member({ dex: 8 }), [worn(CHAIN_MAIL, "body")]).total).toBe(16);
    expect(calculateAc(member({ dex: 8 }), [worn(CHAIN_MAIL, "body"), worn(SHIELD, "off_hand")]).total).toBe(18);
  });

  // PHB 2014 "Armor" (light: full Dex; medium: Dex up to +2; heavy: none)
  it("light armour adds full Dex, medium caps it at 2", () => {
    expect(calculateAc(member({ dex: 16 }), [worn(LEATHER, "body")]).total).toBe(14);
    expect(calculateAc(member({ dex: 20 }), [worn(HALF_PLATE, "body")]).total).toBe(17);
  });

  it("armour counts only in the Body slot", () => {
    expect(calculateAc(member(), [worn(CHAIN_MAIL, "other")]).total).toBe(10);
  });

  it("a shield counts only in the off hand and says so when it is elsewhere", () => {
    const r = calculateAc(member(), [worn(CHAIN_MAIL, "body"), worn(SHIELD, "main_hand")]);
    expect(r.total).toBe(16);
    expect(r.notes).toContain("Your shield only counts in the Off hand slot.");
  });

  it("only one shield counts", () => {
    expect(calculateAc(member(), [worn(SHIELD, "off_hand"), worn(SHIELD, "off_hand")]).total).toBe(12);
  });

  it("a +1 shield is its listed total", () => {
    const plus1 = item({ name: "Shield (+1)", item_type: "shield", armor_class: "3" });
    expect(calculateAc(member(), [worn(plus1, "off_hand")]).total).toBe(13);
  });

  it("body armour with no readable AC adds nothing and says so", () => {
    const r = calculateAc(member(), [worn(item({ name: "Mystery Mail", armor_class: null }), "body")]);
    expect(r.total).toBe(10);
    expect(r.notes[0]).toMatch(/no armor class listed/);
  });

  // PHB 2014 "Fighter: Fighting Style" (Defense: +1 AC while wearing armor)
  it("Defense adds 1 only in armour", () => {
    expect(calculateAc(member(), [worn(CHAIN_MAIL, "body")], [DEFENSE]).total).toBe(17);
    expect(calculateAc(member(), [], [DEFENSE]).total).toBe(10);
  });

  // Bug caught: Defense was found by matching the string "Defense" in `class_choices.fighting_style`, so a level-up pick (stored as a list)
  // and the 2024 feat (stored as a feat id) gave nothing. Either way it now reaches AC through the features the character is granted.
  it("a Defense picked at level-up, or taken as the 2024 feat, adds 1 in armour", () => {
    const row = (id: string, name: string, mechanics: ClassFeature["mechanics"]): ClassFeature => ({ id, name, mechanics } as ClassFeature);
    const classes = [{ className: "Fighter", subclassName: null, levels: 3, classMap: null, subclassMap: null }];
    const acWith = (classChoices: Record<string, unknown>, featuresById: Map<string, ClassFeature> = new Map()) =>
      calculateAc(member(), [worn(CHAIN_MAIL, "body")], engineFeaturesOf(grantedFeatures({ classes, featuresById, classChoices, levelChoices: {}, characterLevel: 3 }))).total;
    expect(acWith({ fighting_style: ["defense"] })).toBe(17);
    expect(acWith({ fighting_style: ["dueling"] })).toBe(16);
    // The stored value is the option's key; a display name or the old single string is not read (the migration converts them).
    expect(acWith({ fighting_style: ["Defense"] })).toBe(16);
    expect(acWith({ fighting_style: "defense" })).toBe(16);
    expect(acWith({ feats: ["srd-2024_defense"] }, new Map([["srd-2024_defense", row("srd-2024_defense", "Defense", { passive: [DEFENSE_EFFECT] })]]))).toBe(17);
  });
});

describe("calculateAc: unarmoured calculations", () => {
  // PHB 2014 "Barbarian: Unarmored Defense" (shields allowed)
  it("Barbarian uses 10 + Dex + Con and keeps a shield", () => {
    const m = member({ dex: 14, con: 16 });
    expect(calculateAc(m, [], [BARBARIAN]).total).toBe(15);
    expect(calculateAc(m, [worn(SHIELD, "off_hand")], [BARBARIAN]).total).toBe(17);
  });

  // PHB 2014 "Monk: Unarmored Defense" (no armor, no shield)
  it("Monk uses 10 + Dex + Wis but not with a shield", () => {
    const m = member({ dex: 16, wis: 16 });
    expect(calculateAc(m, [], [MONK]).total).toBe(16);
    // Shield + plain base would be 15, so the Monk puts the shield down and keeps 16.
    const withShield = calculateAc(m, [worn(SHIELD, "off_hand")], [MONK]);
    expect(withShield.total).toBe(16);
    expect(withShield.notes).toContain("Unarmored Defense does not work while you use a shield.");
    // Bug caught: the shield added to a base that forbids it before comparing: 10 + 0 + 1 = 11 without it loses to the plain 10 + 2 with it.
    expect(calculateAc(member({ wis: 12, dex: 10 }), [worn(SHIELD, "off_hand")], [MONK]).total).toBe(12);
    // A weak Monk is better off with the shield: 10 + 0 + 0 + 2 beats 10 + 0 + 0.
    const weak = calculateAc(member(), [worn(SHIELD, "off_hand")], [MONK]);
    expect(weak.total).toBe(12);
    expect(weak.notes).not.toContain("Unarmored Defense does not work while you use a shield.");
  });

  // SRD 5.1 "Mage Armor" (base AC 13 + Dex modifier)
  it("Mage Armor is 13 + Dex, from the condition on the character", () => {
    expect(calculateAc(member({ dex: 14 }), [], [], [MAGE_ARMOR]).total).toBe(15);
  });

  it("body armour replaces an unarmoured calculation", () => {
    const m = member({ dex: 14, con: 20 });
    expect(calculateAc(m, [worn(LEATHER, "body")], [BARBARIAN]).total).toBe(13); // 11 + 2; UD not combined with armour
  });

  it("takes the highest calculation the character qualifies for", () => {
    const m = member({ dex: 14, con: 12 });
    expect(calculateAc(m, [], [BARBARIAN], [MAGE_ARMOR]).total).toBe(15); // mage armor 13 + 2 beats 10 + 2 + 1
  });

  it("does not ask an unarmoured-by-design character to put armour on", () => {
    expect(calculateAc(member({ dex: 16, wis: 16 }), [], [MONK]).notes).not.toContain("Nothing is equipped in your Body slot.");
    expect(calculateAc(member({ dex: 14 }), [], [], [MAGE_ARMOR]).notes).not.toContain("Nothing is equipped in your Body slot.");
  });

  it("natural armour from a species trait competes with worn armour", () => {
    const natural = feature("Natural Armor", { kind: "ac_base", label: "Natural Armor", base: 15, add: [], allows_shield: true });
    const m = member({ dex: 10 });
    expect(calculateAc(m, [], [natural]).total).toBe(15);
    expect(calculateAc(m, [worn(CHAIN_MAIL, "body")], [natural]).total).toBe(16);
    expect(calculateAc(m, [worn(SHIELD, "off_hand")], [natural]).total).toBe(17);
    const lizardfolk = feature("Natural Armor", { kind: "ac_base", label: "Natural Armor", base: 13, add: [{ kind: "ability", ability: "dex" }], allows_shield: true });
    expect(calculateAc(member({ dex: 14 }), [], [lizardfolk]).total).toBe(15);
  });

  // Bug caught: natural armour's Con and Dex read from a stored formula string, so a trait that adds Constitution did nothing in the AC.
  it("Loxodon natural armour adds Constitution, not Dexterity, and takes a shield", () => {
    const loxodon = feature("Natural Armor", { kind: "ac_base", label: "Natural Armor", base: 12, add: [{ kind: "ability", ability: "con" }], allows_shield: true });
    const m = member({ dex: 16, con: 16 });
    expect(calculateAc(m, [], [loxodon]).total).toBe(15);
    expect(calculateAc(m, [worn(SHIELD, "off_hand")], [loxodon]).total).toBe(17);
  });

  it("Draconic Resilience: 13 + Dex in 2014, 10 + Dex + Cha in 2024", () => {
    const base = { dex: 14, cha: 18 };
    expect(calculateAc(member({ ...base, ruleset: "2014" }), [], [feature("Draconic Resilience", DRACONIC_RESILIENCE_2014_EFFECT)]).total).toBe(15);
    expect(calculateAc(member({ ...base, ruleset: "2024" }), [], [feature("Draconic Resilience", DRACONIC_RESILIENCE_2024_EFFECT)]).total).toBe(16);
  });

  // #1284: the class mirror held only the primary class, so a Fighter 3 / Barbarian 2 lost Unarmored Defense. Features are what a character holds, whichever class gave them.
  it("a feature of any class the character has counts, and a Barbarian / Monk keeps the higher of the two Unarmored Defenses", () => {
    expect(calculateAc(member({ dex: 14, con: 16 }), [], [feature("Second Wind", { kind: "note", text: "x" }), BARBARIAN]).total).toBe(15);
    expect(calculateAc(member({ dex: 14, con: 18, wis: 10 }), [], [BARBARIAN, MONK]).total).toBe(16); // 10 + 2 + 4
    expect(calculateAc(member({ dex: 14, con: 10, wis: 18 }), [], [BARBARIAN, MONK]).total).toBe(16); // 10 + 2 + 4
  });

  // Bug caught: a feature that adds AC only while a toggle is on (Rage-like) read with every toggle off, so it never applied on the sheet.
  it("reads the toggles the character has switched on", () => {
    const raging = feature("Rage", { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { toggle: "rage" } });
    expect(calculateAc(member({ class_choices: { rage_active: true } }), [], [raging]).total).toBe(11);
    expect(calculateAc(member(), [], [raging]).total).toBe(10);
  });

  it("Robe of the Archmagi needs attunement", () => {
    const robe = item({ name: "Robe of the Archmagi", item_type: "wondrous_item", conceptual_key: "robe_of_the_archmagi" });
    expect(calculateAc(member({ dex: 14 }), [worn(robe, "clothes", true)]).total).toBe(17);
    expect(calculateAc(member({ dex: 14 }), [worn(robe, "clothes", false)]).total).toBe(12);
  });
});

describe("calculateAc: magic items", () => {
  const ring = item({ name: "Ring of Protection", item_type: "ring", conceptual_key: "ring_of_protection", requires_attunement: true });
  const cloak = item({ name: "Cloak of Protection", item_type: "wondrous_item", conceptual_key: "cloak_of_protection" });
  const bracers = item({ name: "Bracers of Defense", item_type: "wondrous_item", conceptual_key: "bracers_of_defense" });
  const ioun = item({ name: "Ioun Stone (Protection)", item_type: "wondrous_item", conceptual_key: "ioun_stone_protection" });

  it("Ring and Cloak of Protection add 1 each, only when worn and attuned", () => {
    expect(calculateAc(member(), [worn(ring, "ring", true), worn(cloak, "shoulders", true)]).total).toBe(12);
    const r = calculateAc(member(), [worn(ring, "ring", false)]);
    expect(r.total).toBe(10);
    expect(r.notes).toContain("Attune to Ring of Protection to use its +1 AC.");
  });

  it("a protection item in the wrong slot adds nothing", () => {
    expect(calculateAc(member(), [worn(ring, "other", true)]).total).toBe(10);
  });

  it("Bracers of Defense need no armour and no shield", () => {
    expect(calculateAc(member(), [worn(bracers, "hands", true)]).total).toBe(12);
    expect(calculateAc(member(), [worn(bracers, "hands", true), worn(CHAIN_MAIL, "body")]).total).toBe(16);
    expect(calculateAc(member(), [worn(bracers, "hands", true), worn(SHIELD, "off_hand")]).total).toBe(12);
  });

  it("an attuned Ioun stone counts without a slot", () => {
    expect(calculateAc(member(), [worn(ioun, null, true)]).total).toBe(11);
  });

  // Bug caught: two worn items of one kind dedupe into one source (a bonus counted once), or a boon on the character is lost beside them.
  it("two worn rings each count, and a boon on the character adds beside the gear", () => {
    const second = item({ id: "i2", name: "Ring of Protection", item_type: "ring", conceptual_key: "ring_of_protection" });
    expect(calculateAc(member(), [worn(ring, "ring", true), worn(second, "ring", true)]).total).toBe(12);
    expect(calculateAc(member(), [worn(ring, "ring", true)], [], [{ name: "Shield of Faith", grants: { ac: 2 } }]).total).toBe(13);
  });

  it("parts sum to the total", () => {
    const r = calculateAc(member({ dex: 14 }), [worn(HALF_PLATE, "body"), worn(SHIELD, "off_hand"), worn(cloak, "shoulders", true)], [DEFENSE]);
    expect(r.parts.reduce((s, p) => s + p.value, 0)).toBe(r.total);
    expect(r.total).toBe(21);
    expect(r.parts.map((p) => p.label)).toEqual(["Half Plate Armor", "Dexterity", "Shield", "Defense", "Cloak of Protection"]);
  });
});

describe("wornGearByMember", () => {
  function inv(over: Partial<PartyInventoryItem>): PartyInventoryItem {
    return {
      id: "inv-1", item_id: "i1", library_item_id: null, carried_by: "pm-1", location: "equipped", slot: "body",
      is_attuned: false, quality: "standard", ...over,
    } as PartyInventoryItem;
  }

  it("collects equipped gear per carrier with its slot", () => {
    const got = wornGearByMember([inv({})], [item({ id: "i1" })]);
    expect(got["pm-1"]).toHaveLength(1);
    expect(got["pm-1"][0].slot).toBe("body");
  });

  it("skips packed, ruined, uncarried and unresolvable rows", () => {
    const items = [item({ id: "i1" })];
    expect(wornGearByMember([inv({ location: "backpack", slot: null })], items)).toEqual({});
    expect(wornGearByMember([inv({ quality: "ruined" })], items)).toEqual({});
    expect(wornGearByMember([inv({ carried_by: null })], items)).toEqual({});
    expect(wornGearByMember([inv({ item_id: "missing" })], items)).toEqual({});
  });

  it("resolves shared-library gear by library_item_id (#956)", () => {
    const got = wornGearByMember([inv({ item_id: null, library_item_id: "srd_chain_mail" })], [item({ id: "srd_chain_mail" })]);
    expect(got["pm-1"]).toHaveLength(1);
  });

  it("keeps an attuned Ioun stone from the pack, but not a packed ring", () => {
    const ioun = item({ id: "i2", conceptual_key: "ioun_stone_protection" });
    const ring = item({ id: "i3", conceptual_key: "ring_of_protection" });
    const got = wornGearByMember(
      [inv({ id: "a", item_id: "i2", location: "backpack", slot: null, is_attuned: true }), inv({ id: "b", item_id: "i3", location: "backpack", slot: null, is_attuned: true })],
      [ioun, ring],
    );
    expect(got["pm-1"]).toHaveLength(1);
  });
});

describe("describeAc", () => {
  it("reads as one line, first part plain and the rest signed", () => {
    const r = calculateAc(member({ dex: 8 }), [worn(CHAIN_MAIL, "body"), worn(SHIELD, "off_hand")]);
    expect(describeAc(r)).toBe("Chain Mail 16, Shield +2");
    expect(describeAc(calculateAc(member({ dex: 8 }), []))).toBe("Base 10, Dexterity −1");
  });
});
