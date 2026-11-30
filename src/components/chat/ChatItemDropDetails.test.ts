// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { Item } from "@/types/item.types";
import ChatItemDropDetails from "./ChatItemDropDetails.vue";

const h = vi.hoisted(() => ({ item: null as unknown }));
vi.mock("@/composables/items/useItems", () => ({
  useItem: () => ({ data: ref(h.item), isPending: ref(false) }),
  useResolvedItem: () => ({ data: ref(null), isPending: ref(false) }),
  usePlayerItemProjection: () => ({ data: ref([]), isLoading: ref(false) }),
}));

const show = (over: Partial<Item>) => {
  h.item = { id: "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b", name: "Test", item_type: "armor", rarity: "mundane", tags: [], description: "", ...over };
  return mount(ChatItemDropDetails, { props: { itemId: "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b" }, global: { stubs: { RichTextViewer: true } } });
};

describe("ChatItemDropDetails armor class", () => {
  // Bug caught: the drop card reading the dropped `armor_class` text, so a dropped armour told no AC.
  it("words the armor class from the structured armor, and shows none for an item without armor", () => {
    expect(show({ armor: { kind: "body", category: "heavy", base: 18, dex: "none" } }).text()).toContain("18");
    expect(show({ armor: null }).text()).not.toContain("AC");
  });
});
