import { describe, expect, it } from "vitest";
import { deriveWornSlot, itemFitsSlot } from "./wornSlot";

const item = (over: Partial<Parameters<typeof deriveWornSlot>[0]>) => ({
  name: "Thing", item_type: "wondrous_item", subtype: null, tags: [] as string[], ...over,
});

describe("deriveWornSlot", () => {
  it("places an untagged wondrous item on the feet by its name (Boots of the Winterlands got no slot on import)", () => {
    expect(deriveWornSlot(item({ name: "Boots of the Winterlands" }))).toBe("feet");
  });

  it("never wears by name an item of another type (a weapon Belt Pouch, a boots potion)", () => {
    expect(deriveWornSlot(item({ name: "Belt Pouch", item_type: "weapon" }))).toBeNull();
    expect(deriveWornSlot(item({ name: "Boots of Speed (potion)", item_type: "potion" }))).toBeNull();
  });

  it("does not match a word inside another word", () => {
    expect(deriveWornSlot(item({ name: "Horseshoes of Speed" }))).toBeNull();
  });

  it.each([
    ["boots", "feet"], ["helm", "head"], ["slippers", "feet"], ["shoes", "feet"], ["hood", "head"],
    ["Pauldrons", "shoulders"], ["sash", "waist"],
  ])("a %s tag gives %s, even on an item type the name rule skips", (tag, slot) => {
    expect(deriveWornSlot(item({ name: "Plain", item_type: "armor", tags: [tag] }))).toBe(slot);
  });

  it("an unknown tag gives nothing", () => {
    expect(deriveWornSlot(item({ tags: ["shiny"] }))).toBeNull();
  });

  it("reads the subtype", () => {
    expect(deriveWornSlot(item({ name: "Plain", subtype: "leather boots" }))).toBe("feet");
  });

  it("an item that fits several slots takes the first in the doll's order (a Winter Cloak tagged clothing is worn on the shoulders)", () => {
    expect(deriveWornSlot(item({ name: "Winter Cloak", item_type: "gear", tags: ["clothing"] }))).toBe("shoulders");
  });
});

describe("itemFitsSlot", () => {
  it("takes armor on the body and rings on the ring slot by type only", () => {
    expect(itemFitsSlot({ item_type: "armor" }, "body")).toBe(true);
    expect(itemFitsSlot({ item_type: "wondrous_item", worn_slot: "shoulders" }, "body")).toBe(false);
    expect(itemFitsSlot({ item_type: "ring" }, "ring")).toBe(true);
    expect(itemFitsSlot({ item_type: "armor" }, "ring")).toBe(false);
  });

  it("takes anything in the hands and the other slot", () => {
    expect(itemFitsSlot({ item_type: "weapon" }, "main_hand")).toBe(true);
    expect(itemFitsSlot({ item_type: "wondrous_item" }, "other")).toBe(true);
  });

  it("does not wear an item by its name: Boots of Speed with no worn_slot fits no foot (the name used to decide)", () => {
    const boots = { name: "Boots of Speed", item_type: "wondrous_item", worn_slot: null };
    expect(itemFitsSlot(boots, "feet")).toBe(false);
  });

  it("wears an item on the slot it names, whatever it is called (Stormcrown has no crown word in it)", () => {
    const stormcrown = { item_type: "wondrous_item", worn_slot: "head" } as const;
    expect(itemFitsSlot(stormcrown, "head")).toBe(true);
    expect(itemFitsSlot(stormcrown, "feet")).toBe(false);
  });
});
