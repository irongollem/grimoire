import { describe, expect, it, vi } from "vitest";
import { ref, toValue, type MaybeRefOrGetter } from "vue";
import type { Item } from "@/types/item.types";
import { useItemCardData } from "./useItemCardData";

const seen = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("@/composables/items/useItemsByIds", () => ({
  useItemsByIds: (ids: MaybeRefOrGetter<string[]>) => {
    seen.ids = toValue(ids);
    return { data: ref(new Map([["srd_longsword", { name: "Longsword" }], ["srd_greatsword", { name: "Greatsword" }]])) };
  },
}));

const entry = (over: Partial<Item> = {}) =>
  ({ id: "11111111-2222-4333-8444-555555555555", name: "Wounding", item_type: "weapon", rarity: "rare", weight: null, damage_rolls: null, properties: [], requires_attunement: false, bases: { items: [{ item: "srd_longsword" }, { item: "srd_greatsword" }] }, ...over }) as unknown as Item;
const rows = (item: Item) => useItemCardData(() => item).metaRows.value;

describe("useItemCardData on bases (#1359)", () => {
  // Bug caught: a card for an entry with bases printed no weight, damage or base, so it said nothing of what the item goes on.
  it("an entry prints what it comes on", () => {
    expect(rows(entry())).toContainEqual({ label: "Comes on", value: "Longsword, Greatsword" });
    expect(seen.ids).toEqual(["srd_longsword", "srd_greatsword"]);
  });

  // Bug caught: a held item (a longsword of Wounding) printed the whole list again, though it is one of them.
  it("a held item prints no list, and an item with no bases none either", () => {
    expect(rows(entry({ id: "11111111-2222-4333-8444-555555555555@srd_longsword" })).some((r) => r.label === "Comes on")).toBe(false);
    expect(rows(entry({ bases: null })).some((r) => r.label === "Comes on")).toBe(false);
  });
});
