import { describe, expect, it } from "vitest";
import type { Item } from "@/types/item.types";
import type { InventorySlot } from "@/types/inventory.types";
import type { WornGear } from "@/rules/armorClass";
import type { ItemArmor } from "@/types/itemRules.types";
import { dollOutfitFor } from "./outfit";

function worn(slot: InventorySlot, name: string, armor: ItemArmor | null = null, tags: string[] = []): WornGear {
  return { slot, attuned: false, equipped: true, identified: true, item: { id: name, name, armor, tags, mechanics: {} } as unknown as Item };
}

describe("dollOutfitFor", () => {
  it("shows underclothes when nothing is worn", () => {
    expect(dollOutfitFor([])).toBe("underclothes");
  });
  // Bug caught: the doll's armour was told from how Dex applies, so a light-category piece with a cap, or a name that says "plate", dressed the doll as another kind.
  it("maps armour by its category, whatever its name or Dex rule", () => {
    expect(dollOutfitFor([worn("body", "Plate", { kind: "body", category: "light", base: 11, dex: 2 })])).toBe("armour_light");
    expect(dollOutfitFor([worn("body", "Leather Armor", { kind: "body", category: "medium", base: 11, dex: "full" })])).toBe("armour_medium");
    expect(dollOutfitFor([worn("body", "Plate Armor", { kind: "body", category: "heavy", base: 18, dex: "none" })])).toBe("armour_heavy");
  });
  it("prefers armour over clothes", () => {
    expect(dollOutfitFor([worn("clothes", "Robes", null, ["robes"]), worn("body", "Plate Armor", { kind: "body", category: "heavy", base: 18, dex: "none" })])).toBe("armour_heavy");
  });
  // Bug caught: robes were told apart by a name pattern, so a "Mantle of the Wise" never showed as robes and "Robe Hook" did.
  it("tells robes from other clothes by the `robes` tag, not by the name", () => {
    expect(dollOutfitFor([worn("clothes", "Mantle of the Wise", null, ["robes"])])).toBe("robes");
    expect(dollOutfitFor([worn("clothes", "Traveler's Robes")])).toBe("clothes");
    // Any robe among several worn clothes makes the doll wear robes.
    expect(dollOutfitFor([worn("clothes", "Fine Clothes"), worn("clothes", "Robe of Stars", null, ["robes"])])).toBe("robes");
  });
  it("shows a shield in the body slot as underclothes: it is not body armour", () => {
    expect(dollOutfitFor([worn("body", "Shield", { kind: "shield", bonus: 2 })])).toBe("underclothes");
  });
  it("ignores a body item that is not armour", () => {
    expect(dollOutfitFor([worn("body", "Amulet Case")])).toBe("underclothes");
  });
});
