// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { Item } from "@/types/item.types";
import ItemStatBlock from "./ItemStatBlock.vue";

const item = (over: Partial<Item>) => ({ name: "Test", item_type: "armor", rarity: "mundane", ...over }) as unknown as Item;
const show = (over: Partial<Item>) => mount(ItemStatBlock, { props: { item: item(over), isIdentified: true }, global: { stubs: { WeaponMasteryBadge: true } } });

describe("ItemStatBlock armor class", () => {
  // Bug caught: the row reading the dropped `armor_class` text, so an armour listed in an inventory showed no AC.
  it("words the armor class from the structured armor", () => {
    expect(show({ armor: { kind: "body", category: "medium", base: 14, dex: 2 } }).text()).toContain("14 + Dex (max 2)");
    expect(show({ item_type: "shield", armor: { kind: "shield", bonus: 2 } }).text()).toContain("+2");
  });

  // Bug caught: an Armor Class row with nothing in it for an item that is not armour.
  it("has no armor class row for an item without armor", () => {
    expect(show({ armor: null }).text()).not.toContain("Armor Class");
  });
});

describe("ItemStatBlock cost", () => {
  const block = (rarity: Item["rarity"], isIdentified: boolean) =>
    mount(ItemStatBlock, { props: { item: item({ rarity, cost: "4,000 gp", weight: 3 }), isIdentified }, global: { stubs: { WeaponMasteryBadge: true } } }).text();

  // Bug caught: an unidentified magic item's price saying it is magic.
  it("shows no cost for an unidentified magic item, and keeps what can be told by holding it", () => {
    expect(block("very_rare", false)).not.toContain("4,000 gp");
    expect(block("very_rare", false)).toContain("Weight");
    expect(block("very_rare", true)).toContain("4,000 gp");
    expect(block("mundane", false)).toContain("4,000 gp");
  });
});
