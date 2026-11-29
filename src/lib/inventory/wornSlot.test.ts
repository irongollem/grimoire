import { describe, expect, it } from "vitest";
import { explicitWornSlot, itemFitsSlot, withWornSlot, wornSlotsOf } from "./wornSlot";

const item = (over: Partial<Parameters<typeof wornSlotsOf>[0]>) => ({
  name: "Thing", item_type: "wondrous_item", subtype: null, tags: [] as string[], ...over,
});

describe("wornSlotsOf", () => {
  it("places an untagged vault item on the feet by its name (Boots of the Winterlands could not be worn)", () => {
    expect(wornSlotsOf(item({ name: "Boots of the Winterlands" }))).toEqual(["feet"]);
  });

  it("never wears by name an item of another type (a weapon Belt Pouch, a boots potion)", () => {
    expect(wornSlotsOf(item({ name: "Belt Pouch", item_type: "weapon" }))).toEqual([]);
    expect(wornSlotsOf(item({ name: "Boots of Speed (potion)", item_type: "potion" }))).toEqual([]);
  });

  it("does not match a word inside another word", () => {
    expect(wornSlotsOf(item({ name: "Horseshoes of Speed" }))).toEqual([]);
  });

  it.each([
    ["feet", "feet"], ["helm", "head"], ["slippers", "feet"], ["shoes", "feet"], ["hood", "head"],
    ["Pauldrons", "shoulders"], ["sash", "waist"],
  ])("a %s tag fits %s, even on an item type the name rule skips", (tag, slot) => {
    expect(wornSlotsOf(item({ name: "Plain", item_type: "armor", tags: [tag] }))).toEqual([slot]);
  });

  it("an unknown tag fits nothing", () => {
    expect(wornSlotsOf(item({ tags: ["shiny"] }))).toEqual([]);
  });

  it("reads the subtype", () => {
    expect(wornSlotsOf(item({ name: "Plain", subtype: "leather boots" }))).toEqual(["feet"]);
  });

  it("an explicit slot tag overrides the name", () => {
    expect(wornSlotsOf(item({ name: "Boots of Gripping", tags: ["hands"] }))).toEqual(["hands"]);
  });
});

describe("itemFitsSlot", () => {
  it("takes armor on the body and rings on the ring slot by type only", () => {
    expect(itemFitsSlot(item({ item_type: "armor" }), "body")).toBe(true);
    expect(itemFitsSlot(item({ name: "Cloak", item_type: "wondrous_item" }), "body")).toBe(false);
    expect(itemFitsSlot(item({ item_type: "ring" }), "ring")).toBe(true);
    expect(itemFitsSlot(item({ item_type: "armor" }), "ring")).toBe(false);
  });

  it("takes anything in the hands and the other slot, and a worn slot only by its words", () => {
    expect(itemFitsSlot(item({ item_type: "weapon" }), "main_hand")).toBe(true);
    expect(itemFitsSlot(item({}), "other")).toBe(true);
    expect(itemFitsSlot(item({ name: "Boots of Speed" }), "feet")).toBe(true);
    expect(itemFitsSlot(item({ name: "Boots of Speed" }), "head")).toBe(false);
  });
});

describe("worn-on tag helpers", () => {
  it("replaces an existing slot tag and keeps the other tags in order", () => {
    expect(withWornSlot(["a", "feet", "b"], "head")).toEqual(["a", "b", "head"]);
  });

  it("None removes the slot tag only", () => {
    expect(withWornSlot(["a", "feet", "b"], null)).toEqual(["a", "b"]);
  });

  it("reads the explicit slot back", () => {
    expect(explicitWornSlot(["a", "feet"])).toBe("feet");
    expect(explicitWornSlot(["a"])).toBeNull();
  });
});
