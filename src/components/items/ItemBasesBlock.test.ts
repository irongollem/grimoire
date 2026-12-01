// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import type { Item, ItemIndexEntry } from "@/types/item.types";
import ItemBasesBlock from "./ItemBasesBlock.vue";

const idx = (id: string, name: string, over: Partial<ItemIndexEntry> = {}) => ({ id, name, item_type: "weapon", rarity: "mundane", is_shared: true, bases: null, ...over }) as ItemIndexEntry;
const INDEX = [idx("srd_longsword", "Longsword"), idx("srd_battleaxe", "Battleaxe"), idx("srd_longbow", "Longbow")];
const ROWS = new Map<string, Item>([
  ["srd_longsword", { id: "srd_longsword", name: "Longsword", item_type: "weapon", subtype: "Martial Melee Weapons", properties: [], weapon_range: null } as unknown as Item],
  ["srd_battleaxe", { id: "srd_battleaxe", name: "Battleaxe", item_type: "weapon", subtype: "Martial Melee Weapons", properties: [], weapon_range: null } as unknown as Item],
  ["srd_longbow", { id: "srd_longbow", name: "Longbow", item_type: "weapon", subtype: "Martial Ranged Weapons", properties: ["ammunition"], weapon_range: "150/600" } as unknown as Item],
]);

vi.mock("@/composables/items/useItemIndex", () => ({ useItemIndex: () => ({ data: ref(INDEX), isLoading: ref(false) }) }));
vi.mock("@/composables/items/useItemsByIds", () => ({ useItemsByIds: () => ({ data: ref(ROWS), isLoading: ref(false) }) }));

const stubs = { ImageUpload: true, EntityCombobox: true };
const open = (bases: unknown) => mount(ItemBasesBlock, { props: { itemType: "weapon", entryName: "Wounding", bases: bases as never }, global: { stubs } });
const last = (w: ReturnType<typeof open>) => w.emitted("update:bases")!.at(-1)![0];

describe("ItemBasesBlock", () => {
  it("lists the bases by name, and removes one", async () => {
    const w = open({ items: [{ item: "srd_longsword" }, { item: "srd_battleaxe" }] });
    expect(w.findAll('[data-test="base-row"]').map((r) => r.text())).toEqual(["LongswordRemove", "BattleaxeRemove"]);
    await w.findAll('[data-test="remove-base"]')[0].trigger("click");
    expect(last(w)).toEqual({ items: [{ item: "srd_battleaxe" }] });
  });

  // Bug caught: removing the only base emitted `{items: []}`, which the database refuses on save.
  it("removing the last base emits null", async () => {
    const w = open({ items: [{ item: "srd_longsword" }] });
    await w.find('[data-test="remove-base"]').trigger("click");
    expect(last(w)).toBeNull();
  });

  // Bug caught: a quick add wrote a category, or took a base outside its data (All ranged added a sword).
  it("a quick add writes out the bases the rows' data picks, by id", async () => {
    const w = open(null);
    await w.findAll('[data-test="quick-add"]').find((b) => b.text() === "All ranged")!.trigger("click");
    expect(last(w)).toEqual({ items: [{ item: "srd_longbow" }] });
    await w.findAll('[data-test="quick-add"]').find((b) => b.text() === "All axes")!.trigger("click");
    expect(last(w)).toEqual({ items: [{ item: "srd_longbow" }, { item: "srd_battleaxe" }] });
  });

  // Bug caught: a quick add after picking replaced the list, losing the picture already set on a base.
  it("a quick add keeps what is listed, pictures included", async () => {
    const w = open({ items: [{ item: "srd_longsword", image_url: "https://x/a.webp" }] });
    await w.findAll('[data-test="quick-add"]').find((b) => b.text() === "All swords")!.trigger("click");
    expect(last(w)).toEqual({ items: [{ item: "srd_longsword", image_url: "https://x/a.webp" }] });
    await w.findAll('[data-test="quick-add"]').find((b) => b.text() === "All melee")!.trigger("click");
    expect((last(w) as { items: { item: string }[] }).items.map((b) => b.item)).toEqual(["srd_longsword", "srd_battleaxe"]);
  });

  it("shows how the name pattern reads for the first base, and saves a pattern", async () => {
    const w = open({ name: "{base} of Wounding", items: [{ item: "srd_longsword" }] });
    expect(w.text()).toContain("Reads as: Longsword of Wounding");
    await w.find('[data-test="base-name"]').setValue("Keen {base}");
    expect(last(w)).toEqual({ name: "Keen {base}", items: [{ item: "srd_longsword" }] });
  });

  it("shows the rules' reasons", () => {
    const w = mount(ItemBasesBlock, { props: { itemType: "weapon", entryName: "X", bases: { items: [{ item: "a" }] } as never, errors: ["bases.name: expected text containing {base}, or leave it out"] }, global: { stubs } });
    expect(w.text()).toContain("bases.name");
  });
});
