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
