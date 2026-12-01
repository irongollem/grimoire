import { describe, expect, it } from "vitest";
import { deriveSlotTags, withSlotTags } from "./slotTags";
import { baseGearCost, baseGearWeight } from "./baseGear";

describe("deriveSlotTags", () => {
  it.each([
    ["Cloak of Protection", "wondrous_item", ["shoulders"]],
    ["Winter Cloak", "gear", ["shoulders"]],
    ["Mantle of Spell Resistance", "wondrous_item", ["shoulders"]],
    ["Boots of Speed", "wondrous_item", ["feet"]],
    ["Slippers of Spider Climbing", "wondrous_item", ["feet"]],
    ["Gauntlets of Ogre Power", "wondrous_item", ["hands"]],
    ["Bracers of Defense", "wondrous_item", ["hands"]],
    ["Belt of Hill Giant Strength", "wondrous_item", ["waist"]],
    ["Amulet of Health", "wondrous_item", ["neck"]],
    ["Periapt of Wound Closure", "wondrous_item", ["neck"]],
    ["Brooch of Shielding", "wondrous_item", ["neck"]],
    ["Helm of Brilliance", "wondrous_item", ["head"]],
    ["Eyes of the Eagle", "wondrous_item", ["head"]],
    ["Goggles of Night", "wondrous_item", ["head"]],
    ["Headband of Intellect", "wondrous_item", ["head"]],
    ["Robe of Stars", "wondrous_item", ["clothes"]],
    ["Clothes, Fine", "gear", ["clothes"]],
    ["Wings of Flying", "wondrous_item", ["shoulders"]],
  ] as const)("%s is worn on %j", (name, type, slots) => {
    expect(deriveSlotTags(name, type)).toEqual(slots);
  });

  it.each([
    ["Bag of Holding", "wondrous_item"],
    ["Oil of Slipperiness", "gear"],
    ["Horseshoes of Speed", "wondrous_item"],
    ["Probe", "gear"],
    ["Hatchet", "gear"],
    ["That Which Is Lost", "wondrous_item"],
    ["Cubic Gate", "wondrous_item"],
    ["Ring of Protection", "ring"],
    ["Boots", "potion"],
    ["Shield of Missile Attraction", "shield"],
  ] as const)("%s is not worn by name", (name, type) => {
    expect(deriveSlotTags(name, type)).toEqual([]);
  });

  it("withSlotTags keeps existing tags and never duplicates", () => {
    expect(withSlotTags(["magic"], "Cloak of Elvenkind", "wondrous_item")).toEqual(["magic", "shoulders"]);
    expect(withSlotTags(["shoulders"], "Cloak of Elvenkind", "wondrous_item")).toEqual(["shoulders"]);
  });
});

describe("baseGearWeight", () => {
  it("reads the book weight across both editions' spellings", () => {
    expect(baseGearWeight("Chain mail")).toBe(55);
    expect(baseGearWeight("Plate Armor")).toBe(65);
    expect(baseGearWeight("Shield")).toBe(6);
    expect(baseGearWeight("Crossbow, Hand")).toBe(3);
    expect(baseGearWeight("Hand Crossbow")).toBe(3);
    expect(baseGearWeight("Dart")).toBe(0.25);
    expect(baseGearWeight("Crossbow, Heavy")).toBe(18);
    expect(baseGearWeight("Crossbow, Light")).toBe(5);
    expect(baseGearWeight("  Dagger ")).toBe(1);
    // SRD 5.2 prints 5 lb where 5.1 prints 2.
    expect(baseGearWeight("Warhammer", "2024")).toBe(5);
    expect(baseGearWeight("Warhammer", "2014")).toBe(2);
    expect(baseGearWeight("Mace", "2024")).toBe(4);
  });
  it("is null for anything that is not a base weapon or armor", () => {
    expect(baseGearWeight("Longsword +1")).toBeNull();
    expect(baseGearWeight("Flame Tongue")).toBeNull();
  });
});

describe("baseGearCost", () => {
  // SRD "Weapons" and "Armor" tables. Bug caught: a held magic weapon priced without the weapon it is made from.
  it("is the book's price across both editions' spellings, and null for anything else", () => {
    expect([baseGearCost("Crossbow, hand"), baseGearCost("Plate Armor"), baseGearCost("Dart"), baseGearCost("Quarterstaff")]).toEqual(["75 gp", "1500 gp", "5 cp", "2 sp"]);
    expect(baseGearCost("Flame Tongue")).toBeNull();
  });
});
