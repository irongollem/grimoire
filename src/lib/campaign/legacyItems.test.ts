import { describe, expect, it } from "vitest";
import { upgradeItemArmor, upgradeItemRation, upgradeItemWornSlot } from "./legacyItems";

const armor = (armor_class: unknown, over: Record<string, unknown> = {}) => upgradeItemArmor({ id: "i", name: "Coat", item_type: "armor", armor_class, ...over });

describe("upgradeItemArmor", () => {
  // Bug: an older file's armor arriving with no armor value, so its wearer drops to 10 + Dex.
  it.each([
    ["18", { kind: "body", category: "heavy", base: 18, dex: "none" }],
    ["11 + Dex modifier", { kind: "body", category: "light", base: 11, dex: "full" }],
    ["14 + Dex modifier (max 2)", { kind: "body", category: "medium", base: 14, dex: 2 }],
  ])("reads %s", (text, expected) => {
    expect(armor(text)).toEqual({ id: "i", name: "Coat", item_type: "armor", armor: expected, mechanics: {} });
  });

  // Bug: the bonus counted twice, once in the total the text writes and once as an effect.
  it("takes a bonus off the total and makes it an effect, whether the text or the name says it", () => {
    const bonus = { passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }] };
    expect(armor("+1 (16)")).toMatchObject({ armor: { base: 16 }, mechanics: bonus });
    expect(armor("17", { name: "Chain Mail +1" })).toMatchObject({ armor: { base: 16 }, mechanics: bonus });
  });

  // Bug: "11 + Dex modifier +2" making a shield worth 11 (the report that started wave 5b).
  it.each([["+2", 2], ["2", 2], ["11 + Dex modifier +2", 2], ["a stout shield", 2]])("a shield written %s is worth %i", (text, bonus) => {
    expect(armor(text, { item_type: "shield" })).toMatchObject({ armor: { kind: "shield", bonus } });
  });

  // Bug: a file written since losing its own armor to the old key's reading, or a sword gaining armor.
  it("keeps an item's own data, gives nothing to what is not armor, and drops the old key either way", () => {
    expect(armor("18", { armor: { kind: "body", base: 12 } })).toEqual({ id: "i", name: "Coat", item_type: "armor", armor: { kind: "body", base: 12 } });
    expect(armor("18", { item_type: "weapon" })).toEqual({ id: "i", name: "Coat", item_type: "weapon" });
    expect(armor(null)).toEqual({ id: "i", name: "Coat", item_type: "armor" });
    const current = { id: "i", name: "Coat" };
    expect(upgradeItemArmor(current)).toBe(current);
  });
});

describe("upgradeItemWornSlot", () => {
  it("turns a slot tag into worn_slot and drops the tag, keeping the other tags (an old bundle's Boots lost their slot on import)", () => {
    expect(upgradeItemWornSlot({ name: "Boots", tags: ["magic", "feet"] })).toEqual({ name: "Boots", tags: ["magic"], worn_slot: "feet" });
  });

  it("takes the first slot in the doll's order when several tags name one", () => {
    expect(upgradeItemWornSlot({ tags: ["feet", "head"] })).toMatchObject({ worn_slot: "head", tags: [] });
  });

  it("keeps a worn_slot the file already has", () => {
    expect(upgradeItemWornSlot({ tags: ["feet"], worn_slot: "hands" })).toMatchObject({ worn_slot: "hands", tags: [] });
  });

  it("reads the words once for a file item with no slot tag and no worn_slot key, as the migration did for stored rows", () => {
    expect(upgradeItemWornSlot({ name: "Boots of Speed", item_type: "wondrous_item", tags: ["magic"] })).toMatchObject({ worn_slot: "feet" });
  });

  it("gives null to a file item whose words place it nowhere", () => {
    expect(upgradeItemWornSlot({ name: "Rope", item_type: "gear", tags: [] })).toMatchObject({ worn_slot: null });
  });

  it("keeps a worn_slot of null the file wrote, even when the name says boots (the DM cleared it)", () => {
    expect(upgradeItemWornSlot({ name: "Boots of Speed", item_type: "wondrous_item", tags: [], worn_slot: null })).toMatchObject({ worn_slot: null });
  });
});

describe("upgradeItemRation", () => {
  it("turns the ration tag into is_ration and drops the tag", () => {
    expect(upgradeItemRation({ name: "Hardtack", tags: ["food", "ration"] })).toEqual({ name: "Hardtack", tags: ["food"], is_ration: true });
  });

  it("reads a name starting Rations as a ration, as the old setting-out rule did", () => {
    expect(upgradeItemRation({ name: "Rations (1 day)", tags: [] })).toMatchObject({ is_ration: true });
  });

  it("does not read a name that merely begins with the letters", () => {
    expect(upgradeItemRation({ name: "Rationsmith Ledger", tags: [] })).toMatchObject({ is_ration: false });
  });

  it("keeps an is_ration the file already has", () => {
    expect(upgradeItemRation({ name: "Rations", tags: [], is_ration: false })).toMatchObject({ is_ration: false });
  });
});
