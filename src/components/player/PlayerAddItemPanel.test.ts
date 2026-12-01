import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import PlayerAddItemPanel from "./PlayerAddItemPanel.vue";
import type { ItemIndexEntry } from "@/types/item.types";

vi.mock("@/composables/items/useItemsByIds", () => ({
  useItemsByIds: () => ({
    data: ref(
      new Map([
        ["srd_flame@srd_sword", { id: "srd_flame@srd_sword", name: "Flame Tongue (Sword)" }],
        ["srd_sword", { id: "srd_sword", name: "Sword", image_url: null }],
      ]),
    ),
  }),
}));

const EntityComboboxStub = {
  props: ["modelValue", "options"],
  emits: ["update:modelValue"],
  template: "<ul><li v-for='o in options' :key='o.id' :data-id='o.id' @click=\"$emit('update:modelValue', o.id)\">{{ o.name }}</li></ul>",
};
const items = [
  { id: "srd_rope", name: "Rope", rarity: "mundane" },
  { id: "srd_flame", name: "Flame Tongue", rarity: "rare", bases: { items: [{ item: "srd_sword" }] } },
] as unknown as ItemIndexEntry[];
const mountIt = () => mount(PlayerAddItemPanel, { props: { allItems: items }, global: { stubs: { EntityCombobox: EntityComboboxStub } } });

describe("PlayerAddItemPanel", () => {
  it("adds a plain item at once", async () => {
    const w = mountIt();
    await w.get("li[data-id=srd_rope]").trigger("click");
    await w.get("form").trigger("submit");
    expect(w.emitted("submit")).toEqual([["srd_rope", "Rope", 1]]);
  });

  // Bug: an entry with bases was added bare, with no base (the database refuses it), because the id alone went where the reference should.
  it("refuses an entry with bases until a base is chosen, then adds the whole reference under its composed name", async () => {
    const w = mountIt();
    await w.get("li[data-id=srd_flame]").trigger("click");
    await w.get("form").trigger("submit");
    expect(w.emitted("submit")).toBeUndefined();
    await w.get("[data-testid=base-option]").setValue(true);
    await w.get("form").trigger("submit");
    expect(w.emitted("submit")).toEqual([["srd_flame@srd_sword", "Flame Tongue (Sword)", 1]]);
  });
});
