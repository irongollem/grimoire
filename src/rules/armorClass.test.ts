import { describe, it, expect } from "vitest";
import {
  calculateAc as calculateAcWith,
  characterScores,
  describeAc,
  rosterArmorClass,
  gearEffects,
  wearingOf,
  wornArmorOf,
  wornGearByMember,
  wornShieldOf,
  type AcMember,
  type WornGear,
} from "@/rules/armorClass";
import { d20Subject } from "@/rules/d20";
import type { PassiveEffect, Sourced } from "@/systems/dnd5e/engine/effects.types";
import { askD20, resolveSpeed } from "@/systems/dnd5e/engine/resolve";
import type { EngineCondition, EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import {
  BARBARIAN_UNARMORED_DEFENSE_EFFECT,
  DEFENSE_EFFECT,
  DRACONIC_RESILIENCE_2014_EFFECT,
  DRACONIC_RESILIENCE_2024_EFFECT,
  MONK_UNARMORED_DEFENSE_EFFECT,
} from "@/rules/features/catalogue/passives";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { scoreGear } from "@/test/wornScoreGear";
import { grantedFeatures } from "@/rules/features/characterFeatures";
import type { ClassFeature } from "@/types/feature.types";
import type { InventorySlot, PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";
import type { ItemArmor } from "@/types/itemRules.types";

function item(over: Partial<Item>): Item {
  return {
    id: "i1",
    user_id: "u1",
    name: "Item",
    item_type: "armor",
    subtype: null,
    rarity: "mundane",
    requires_attunement: false,
    armor: null,
    mechanics: {},
    tags: [],
    description: "",
    ...over,
  } as Item;
}

const body = (category: "light" | "medium" | "heavy", base: number, dex: "full" | "none" | number, more: Partial<Extract<ItemArmor, { kind: "body" }>> = {}): ItemArmor => ({ kind: "body", category, base, dex, ...more });
const bonus = (value: number, when?: PassiveEffect["when"]): PassiveEffect => ({ kind: "ac_bonus", add: [{ kind: "flat", value }], ...(when === undefined ? {} : { when }) });

const CHAIN_MAIL = item({ name: "Chain Mail", armor: body("heavy", 16, "none", { strength: 13, stealth_disadvantage: true }) });
const LEATHER = item({ name: "Leather Armor", armor: body("light", 11, "full") });
const HALF_PLATE = item({ name: "Half Plate Armor", armor: body("medium", 15, 2) });
const SHIELD = item({ name: "Shield", item_type: "shield", armor: { kind: "shield", bonus: 2 } });

function worn(it: Item, slot: InventorySlot | null, attuned = false, over: Partial<WornGear> = {}): WornGear {
  return { item: it, slot, attuned, equipped: slot !== null, identified: true, ...over };
}

function member(over: Partial<AcMember> = {}): AcMember {
  return { id: "pm-1", ruleset: "2014", level: 5, unspent_levels: 0, proficiency_bonus: 3, class_choices: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, rule_effects: [], ...over };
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

describe("an item's armour is its data", () => {
  it("wears as the armour the item's `armor` says, with Dex as its cap says", () => {
    expect(wornArmorOf(CHAIN_MAIL)).toEqual({ label: "Chain Mail", base: 16, dexCap: "none" });
    expect(wornArmorOf(LEATHER)).toEqual({ label: "Leather Armor", base: 11, dexCap: null });
    expect(wornArmorOf(HALF_PLATE)).toEqual({ label: "Half Plate Armor", base: 15, dexCap: 2 });
    expect(wornShieldOf(SHIELD)).toEqual({ label: "Shield", bonus: 2 });
  });

  // Bug caught: armour was found by the item's name or conceptual key, so a renamed or homebrew piece, or an unnamed "Mithral Armor (Plate)", wore as nothing.
  it("is not read from the name or the key", () => {
    const named = item({ name: "Plate", conceptual_key: "plate" });
    expect(wornArmorOf(named)).toBeNull();
    expect(wornArmorOf(item({ name: "Wyrmhide Thing", armor: body("heavy", 19, "none") }))?.base).toBe(19);
  });

  it("a shield is not body armour, and body armour is not a shield", () => {
    expect(wornArmorOf(SHIELD)).toBeNull();
    expect(wornShieldOf(CHAIN_MAIL)).toBeNull();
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

  it("a +1 shield is the shield and a bonus effect on top", () => {
    const plus1 = item({ name: "Shield (+1)", item_type: "shield", armor: { kind: "shield", bonus: 2 }, mechanics: { passive: [bonus(1)] } });
    const r = calculateAc(member(), [worn(plus1, "off_hand")]);
    expect(r.total).toBe(13);
    expect(r.parts.map((p) => p.label)).toEqual(["Base", "Dexterity", "Shield (+1)", "Shield (+1)"]);
  });

  it("body armour with no armour data adds nothing and says so", () => {
    const r = calculateAc(member(), [worn(item({ name: "Mystery Mail", armor: null }), "body")]);
    expect(r.total).toBe(10);
    expect(r.notes[0]).toMatch(/no armor class listed/);
  });

  it("a shield with no armour data adds nothing and says so", () => {
    const r = calculateAc(member(), [worn(item({ name: "Mystery Shield", item_type: "shield", armor: null }), "off_hand")]);
    expect(r.total).toBe(10);
    expect(r.notes).toContain("Your shield has no armor class listed, so it adds nothing yet.");
  });

  // Bug caught: the armour kind a `when.armor` asks about was worked out from the Dex cap, so a light-category armour with a cap (or any piece whose category is its own) read as another kind.
  it("the category comes from `armor.category`, not from how Dex applies", () => {
    const studded = item({ name: "Odd Leather", armor: body("light", 12, 2) });
    const lightBonus = feature("Light Training", bonus(1, { armor: "light" }));
    const heavyBonus = feature("Heavy Training", bonus(1, { armor: "heavy" }));
    expect(calculateAc(member(), [worn(studded, "body")], [lightBonus]).total).toBe(13);
    expect(calculateAc(member(), [worn(studded, "body")], [heavyBonus]).total).toBe(12);
  });

  // Bug caught: the Strength a heavy armour asks for was ignored, so a weak character wore plate with no word of the speed it costs.
  it("says when Strength is below what the armour asks, and not otherwise", () => {
    const plate = item({ name: "Plate", armor: body("heavy", 18, "none", { strength: 15 }) });
    expect(calculateAc(member({ str: 14 }), [worn(plate, "body")]).notes).toContain("Your strength is below the 15 this armour asks: your speed drops by 10 ft.");
    expect(calculateAc(member({ str: 15 }), [worn(plate, "body")]).notes.join(" ")).not.toMatch(/strength is below/);
    expect(calculateAc(member({ str: 3 }), [worn(LEATHER, "body")]).notes.join(" ")).not.toMatch(/strength is below/);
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
    const robe = item({
      name: "Robe of the Archmagi",
      item_type: "wondrous_item",
      mechanics: { passive: [{ kind: "ac_base", label: "Robe of the Archmagi", base: 15, add: [{ kind: "ability", ability: "dex" }], allows_shield: true, when: { armor: "none", attuned: true } }] },
    });
    expect(calculateAc(member({ dex: 14 }), [worn(robe, "clothes", true)]).total).toBe(17);
    expect(calculateAc(member({ dex: 14 }), [worn(robe, "clothes", false)]).total).toBe(12);
  });
});

describe("calculateAc: magic items", () => {
  const ring = item({ name: "Ring of Protection", item_type: "ring", requires_attunement: true, mechanics: { passive: [bonus(1, { attuned: true })] } });
  const cloak = item({ name: "Cloak of Protection", item_type: "wondrous_item", mechanics: { passive: [bonus(1, { attuned: true })] } });
  const bracers = item({ name: "Bracers of Defense", item_type: "wondrous_item", mechanics: { passive: [bonus(2, { attuned: true, armor: "none", shield: false })] } });
  const ioun = item({ name: "Ioun Stone (Protection)", item_type: "wondrous_item", mechanics: { passive: [bonus(1, { attuned: true, equipped: false })] } });

  it("Ring and Cloak of Protection add 1 each, only when worn and attuned", () => {
    expect(calculateAc(member(), [worn(ring, "ring", true), worn(cloak, "shoulders", true)]).total).toBe(12);
    const r = calculateAc(member(), [worn(ring, "ring", false)]);
    expect(r.total).toBe(10);
    expect(r.notes).toContain("Attune to Ring of Protection to use it.");
  });

  // Bug caught: an item effect was collected whether or not the item was on, so a Ring of Protection in the pack gave its bonus.
  it("an effect of an item that is not equipped does not hold, and an item with no attunement ask needs none", () => {
    const sling = item({ name: "Ring of Warding", item_type: "ring", mechanics: { passive: [bonus(1)] } });
    expect(calculateAc(member(), [worn(sling, "ring", false, { equipped: false })]).total).toBe(10);
    expect(calculateAc(member(), [worn(sling, "ring", false)]).total).toBe(11);
  });

  it("says nothing about attunement for an item that is not worn", () => {
    expect(calculateAc(member(), [worn(ring, null, false, { equipped: false })]).notes.join(" ")).not.toMatch(/Attune/);
  });

  it("Bracers of Defense need no armour and no shield", () => {
    expect(calculateAc(member(), [worn(bracers, "hands", true)]).total).toBe(12);
    expect(calculateAc(member(), [worn(bracers, "hands", true), worn(CHAIN_MAIL, "body")]).total).toBe(16);
    expect(calculateAc(member(), [worn(bracers, "hands", true), worn(SHIELD, "off_hand")]).total).toBe(12);
  });

  // Bug caught: `when.equipped: false` was ignored, so an Ioun stone that orbits the carrier needed a slot like a worn item.
  it("an attuned Ioun stone counts from the pack (`when.equipped: false`), and not before it is attuned", () => {
    expect(calculateAc(member(), [worn(ioun, null, true, { equipped: false })]).total).toBe(11);
    const r = calculateAc(member(), [worn(ioun, null, false, { equipped: false })]);
    expect(r.total).toBe(10);
    expect(r.notes).toContain("Attune to Ioun Stone (Protection) to use it.");
  });

  // Bug caught: a `when.attuned: false` read as "no ask", so an item that works only while NOT attuned worked attuned too.
  it("`when.attuned: false` holds only while the item is not attuned", () => {
    const uncommitted = item({ name: "Charm", item_type: "wondrous_item", mechanics: { passive: [bonus(1, { attuned: false })] } });
    expect(calculateAc(member(), [worn(uncommitted, "neck", false)]).total).toBe(11);
    expect(calculateAc(member(), [worn(uncommitted, "neck", true)]).total).toBe(10);
  });

  // Bug caught: an unidentified magic item showed its magic. Armour is known by looking; magic is not.
  it("an unidentified item gives its armour and none of its mechanics", () => {
    const plus1 = item({ name: "Chain Mail +1", armor: body("heavy", 16, "none"), mechanics: { passive: [bonus(1)] } });
    expect(calculateAc(member(), [worn(plus1, "body")]).total).toBe(17);
    expect(calculateAc(member(), [worn(plus1, "body", false, { identified: false })]).total).toBe(16);
    expect(calculateAc(member(), [worn(ring, "ring", true, { identified: false })]).total).toBe(10);
  });

  it("+1 chain mail is the mundane armour with a bonus effect on top", () => {
    const plus1 = item({ name: "Chain Mail +1", armor: body("heavy", 16, "none"), mechanics: { passive: [bonus(1)] } });
    const r = calculateAc(member(), [worn(plus1, "body")]);
    expect(r.parts.map((p) => [p.label, p.value])).toEqual([["Chain Mail +1", 16], ["Chain Mail +1", 1]]);
    expect(r.total).toBe(17);
  });

  // Bug caught: two worn items of one kind dedupe into one source (a bonus counted once), or a boon on the character is lost beside them.
  it("two worn rings each count, and a boon on the character adds beside the gear", () => {
    const second = item({ id: "i2", name: "Ring of Protection", item_type: "ring", mechanics: { passive: [bonus(1, { attuned: true })] } });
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

describe("gearEffects", () => {
  // Bug caught: armour's Stealth disadvantage was a line of text, so no roll ever had it.
  it("body armour with Stealth disadvantage gives disadvantage on a Stealth check, named for the armour, in both editions", () => {
    const effects = gearEffects([worn(CHAIN_MAIL, "body")]).effects;
    for (const ruleset of ["2014", "2024"] as const) {
      const stealth = askD20(d20Subject({ conditions: [], items: effects }), { ruleset, test: { roll: "check", ability: "dex", skill: "stealth", proficient: true } });
      expect(stealth.mode).toBe("disadvantage");
      expect(stealth.reasons.map((r) => r.source.label)).toEqual(["Chain Mail"]);
      const perception = askD20(d20Subject({ conditions: [], items: effects }), { ruleset, test: { roll: "check", ability: "wis", skill: "perception", proficient: true } });
      expect(perception.mode).toBe("normal");
    }
  });

  it("gives no Stealth disadvantage outside the Body slot, or from armour without it", () => {
    expect(gearEffects([worn(CHAIN_MAIL, null, false, { equipped: false })]).effects).toEqual([]);
    expect(gearEffects([worn(LEATHER, "body")]).effects).toEqual([]);
  });

  it("an unidentified armour is still seen to be noisy (and heavy)", () => {
    expect(gearEffects([worn(CHAIN_MAIL, "body", false, { identified: false })]).effects).toHaveLength(2);
  });

  // Bug: heavy armor's Strength requirement was only printed, so a weak wearer of chain mail walked at full speed.
  it("worn body armor that asks for Strength slows the wearer by 10 ft below it, and not at or above it", () => {
    const effects = gearEffects([worn(CHAIN_MAIL, "body")]).effects;
    const speedWith = (str: number) => {
      const creature = { conditions: [], items: effects, abilityScores: { str, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
      return resolveSpeed({ ...d20Subject(creature), speeds: { walk: 30 } }, { ruleset: "2014" });
    };
    expect(speedWith(12).value).toBe(20);
    expect(speedWith(12).reasons.map((r) => r.source.label)).toEqual(["Chain Mail"]);
    expect(speedWith(13).value).toBe(30);
  });

  // Bug: a suit in the pack, or armor without a Strength requirement, slowed its carrier.
  it("gives no speed penalty outside the Body slot or from armor that asks for no Strength", () => {
    const slows = (e: Sourced) => e.effect.kind === "speed";
    expect(gearEffects([worn(CHAIN_MAIL, null, false, { equipped: false })]).effects.some(slows)).toBe(false);
    expect(gearEffects([worn(LEATHER, "body")]).effects.some(slows)).toBe(false);
  });

  // Bug: unidentified armor is still worn and seen, so it slows like it is noisy (it must not escape the penalty).
  it("an unidentified suit still slows", () => {
    expect(gearEffects([worn(CHAIN_MAIL, "body", false, { identified: false })]).effects.filter((e) => e.effect.kind === "speed")).toHaveLength(1);
  });

  it("hands the engine an effect without its item conditions, keeping the rest of its `when`", () => {
    const ring = item({ name: "R", item_type: "ring", mechanics: { passive: [bonus(1, { attuned: true, equipped: true, shield: false })] } });
    expect(gearEffects([worn(ring, "ring", true)]).effects[0].effect).toEqual(bonus(1, { shield: false }));
  });

  // Bug caught: a ring's save bonus was added by a second table beside the engine, so a save counted it twice or on one path only.
  it("a Ring of Protection's save bonus reaches a save through the engine, once", () => {
    const ring = item({
      name: "Ring of Protection",
      item_type: "ring",
      mechanics: { passive: [bonus(1, { attuned: true }), { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] },
    });
    const effects = gearEffects([worn(ring, "ring", true)]).effects;
    const save = askD20(d20Subject({ conditions: [], items: effects }), { ruleset: "2014", test: { roll: "save", ability: "wis" } });
    expect(save.bonus).toBe(1);
    expect(askD20(d20Subject({ conditions: [], items: gearEffects([worn(ring, "ring", false)]).effects }), { ruleset: "2014", test: { roll: "save", ability: "wis" } }).bonus).toBe(0);
  });
});

describe("wornGearByMember", () => {
  function inv(over: Partial<PartyInventoryItem>): PartyInventoryItem {
    return {
      id: "inv-1", item_id: "i1", library_item_id: null, carried_by: "pm-1", location: "equipped", slot: "body",
      is_attuned: false, is_identified: true, quality: "standard", ...over,
    } as PartyInventoryItem;
  }

  it("collects equipped gear per carrier with its slot, and whether it is identified", () => {
    const got = wornGearByMember([inv({ is_identified: false })], [item({ id: "i1" })]);
    expect(got["pm-1"]).toHaveLength(1);
    expect(got["pm-1"][0]).toMatchObject({ slot: "body", equipped: true, identified: false });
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

  // Bug caught: a packed item whose effect says it needs no equipping (an Ioun stone) was dropped with every other packed item, or every packed item came along.
  it("keeps a packed item only when one of its effects works without being equipped", () => {
    const ioun = item({ id: "i2", mechanics: { passive: [bonus(1, { equipped: false })] } });
    const ring = item({ id: "i3", mechanics: { passive: [bonus(1)] } });
    const got = wornGearByMember(
      [inv({ id: "a", item_id: "i2", location: "backpack", slot: null, is_attuned: true }), inv({ id: "b", item_id: "i3", location: "backpack", slot: null, is_attuned: true })],
      [ioun, ring],
    );
    expect(got["pm-1"]).toHaveLength(1);
    expect(got["pm-1"][0]).toMatchObject({ slot: null, equipped: false, item: { id: "i2" } });
  });
});

describe("describeAc", () => {
  it("reads as one line, first part plain and the rest signed", () => {
    const r = calculateAc(member({ dex: 8 }), [worn(CHAIN_MAIL, "body"), worn(SHIELD, "off_hand")]);
    expect(describeAc(r)).toBe("Chain Mail 16, Shield +2");
    expect(describeAc(calculateAc(member({ dex: 8 }), []))).toBe("Base 10, Dexterity −1");
  });
});

describe("wearingOf and the d20 rolls (`when.armor` / `when.shield` true to life)", () => {
  const noArmour = feature("Unarmoured Edge", { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { armor: "none" } });
  const shielded = feature("Shield Training", { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 2 }], when: { shield: true } });
  const save = (creature: Parameters<typeof d20Subject>[0]) => askD20(d20Subject(creature), { ruleset: "2014", test: { roll: "save", ability: "dex" } });

  it("reads the kind of armour and the shield from the gear", () => {
    expect(wearingOf([worn(CHAIN_MAIL, "body"), worn(SHIELD, "off_hand")])).toMatchObject({ armor: "heavy", wornArmor: { base: 16 }, shield: { bonus: 2 } });
    expect(wearingOf([])).toEqual({ armor: "none", wornArmor: null, shield: null });
  });

  // Bug caught: a save never saw the armour, so an effect "only in no armour" applied to a knight in plate.
  it("judges a `when.armor` and `when.shield` by what is worn", () => {
    const f = [noArmour, shielded];
    expect(save({ conditions: [], features: f, wearing: wearingOf([worn(CHAIN_MAIL, "body")]) }).bonus).toBe(0);
    expect(save({ conditions: [], features: f, wearing: wearingOf([]) }).bonus).toBe(1);
    expect(save({ conditions: [], features: f, wearing: wearingOf([worn(SHIELD, "off_hand")]) }).bonus).toBe(3); // no body armour (+1) and a shield (+2)
  });

  it("an armour a feature forbids does not count as worn", () => {
    const carapace = feature("Carapace", { kind: "armor_restriction", forbids: ["heavy"] });
    expect(save({ conditions: [], features: [noArmour, carapace], wearing: wearingOf([worn(CHAIN_MAIL, "body")]) }).bonus).toBe(1);
  });

  // Bug caught: gear not yet read counted as "nothing worn", so a roll asked early applied an effect that needs bare skin.
  it("with its gear unknown, offers such an effect instead of applying it, and applies one with no ask", () => {
    const plain = feature("Plain", { kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 5 }] });
    const a = save({ conditions: [], features: [noArmour, plain], wearing: "unknown" });
    expect(a.bonus).toBe(5);
    expect(a.offers.map((o) => o.source.label)).toEqual(["Unarmoured Edge"]);
    expect(save({ conditions: [], features: [noArmour] }).offers).toEqual([]);
  });

  it("a creature with no `wearing` (a monster) is judged as before: nothing worn", () => {
    expect(save({ conditions: [], features: [noArmour] }).bonus).toBe(1);
  });
});

describe("rosterArmorClass", () => {
  // Bug caught: a roster baked the boons in with the AC, so `attackedArmorClass` (which adds them from the live conditions) counted Shield of Faith twice.
  it("keeps a Mage Armor base but leaves a spell's boon out", () => {
    const conditions: EngineCondition[] = [MAGE_ARMOR, { name: "Shield of Faith", grants: { ac: 2 } }];
    expect(calculateAc(member({ dex: 14 }), [], [], conditions).total).toBe(15 + 2);
    expect(rosterArmorClass(member({ dex: 14 }), [], [], conditions)).toBe(15);
  });
});

describe("characterScores: the one path to a character's scores", () => {
  const stored = member({ con: 12, str: 8, dex: 10 });
  // Bug caught: the Con save, the HP and the AC all read the stored column, so an attuned Amulet of Health changed nothing.
  it("raises a score to what an attuned item sets, and ignores the item until it is attuned", () => {
    expect(characterScores(stored, { worn: [scoreGear("Amulet of Health", "con", 19, true)] }).con).toBe(19);
    expect(characterScores(stored, { worn: [scoreGear("Amulet of Health", "con", 19, false)] }).con).toBe(12);
  });

  // Bug caught: gear that lifts a score while Wild Shaped, when the form wears nothing and brings its own Str, Dex and Con.
  it("a Wild Shape form's Str, Dex and Con replace the result, and the gear lifts nothing in a form", () => {
    const belt = scoreGear("Belt of Hill Giant Strength", "str", 21, true);
    expect(characterScores(stored, { worn: [belt], form: { str: 15, dex: 12, con: 14 } })).toMatchObject({ str: 15, dex: 12, con: 14 });
    expect(characterScores(stored, { worn: [scoreGear("Headband of Intellect", "int", 19, true)], form: { str: 15, dex: 12, con: 14 } }).int).toBe(10);
  });

  it("raises a score from a held feature's effect", () => {
    const boon = feature("Boon", { kind: "ability_score", ability: "wis", op: "at_least", value: 18 });
    expect(characterScores(stored, { features: [boon] }).wis).toBe(18);
  });

  // The levelling, editing and multiclass paths read the stored columns and must keep doing so: this path never writes them back.
  it("leaves the stored columns alone", () => {
    const row = member({ con: 12 });
    characterScores(row, { worn: [scoreGear("Amulet of Health", "con", 19, true)] });
    expect(row.con).toBe(12);
  });

  // Bug caught: heavy armour's Strength requirement read the stored Strength, so a Belt of Giant Strength still cost the 10 ft of speed.
  it("a Belt of Giant Strength meets heavy armour's Strength requirement", () => {
    const belt = scoreGear("Belt of Hill Giant Strength", "str", 21, true);
    const asks = "Your strength is below the 13 this armour asks: your speed drops by 10 ft.";
    expect(calculateAc(member({ str: 8 }), [worn(CHAIN_MAIL, "body")]).notes).toContain(asks);
    expect(calculateAc(member({ str: 8 }), [worn(CHAIN_MAIL, "body"), belt]).notes).not.toContain(asks);
    expect(calculateAc(member({ str: 8 }), [worn(CHAIN_MAIL, "body"), scoreGear("Belt of Hill Giant Strength", "str", 21, false)]).notes).toContain(asks);
  });

  // Bug caught: Dexterity for AC read the stored score, so Gloves of Dexterity raised initiative and attacks but not armour class.
  it("Dexterity from an item reaches armour class", () => {
    expect(calculateAc(member({ dex: 10 }), [scoreGear("Gloves of Dexterity", "dex", 20, true)]).total).toBe(15);
    expect(calculateAc(member({ dex: 10 }), [scoreGear("Gloves of Dexterity", "dex", 20, false)]).total).toBe(10);
  });
});
