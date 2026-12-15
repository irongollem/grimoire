// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { Item } from "@/types/item.types";
import ChatItemDropDetails from "./ChatItemDropDetails.vue";

const h = vi.hoisted(() => ({ item: null as unknown, library: {} as Record<string, unknown> }));
vi.mock("@/composables/items/useItems", () => ({
  useItem: () => ({ data: ref(h.item), isPending: ref(false) }),
  useResolvedItem: (id: { value: string }) => ({ data: ref(h.library[id.value] === undefined ? null : { item: h.library[id.value], isShared: true }), isPending: ref(false) }),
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

describe("ChatItemDropDetails on a base (#1359)", () => {
  // Bug caught: the details card looking up the whole reference `entry@base` as an entry id, so a dropped Flame Tongue
  // longsword resolved to nothing (or to the bare entry with no weapon of its own).
  it("shows the entry composed on its base, not the bare entry", () => {
    h.library = {
      srd_flame_tongue: { id: "srd_flame_tongue", name: "Flame Tongue", item_type: "weapon", rarity: "rare", tags: [], description: "", cost: null, bases: { items: [{ item: "srd_longsword" }] } },
      srd_longsword: { id: "srd_longsword", name: "Longsword", item_type: "weapon", rarity: "mundane", tags: [], description: "", cost: "15 gp", weight: 3 },
    };
    h.item = null;
    const wrapper = mount(ChatItemDropDetails, { props: { itemId: "srd_flame_tongue@srd_longsword" }, global: { stubs: { RichTextViewer: true } } });
    // The subtype is the base's name, the price the rarity's plus the base's.
    expect(wrapper.text()).toContain("Weapon, Longsword");
    expect(wrapper.text()).toContain("4,015 gp");
    h.library = {};
  });
});

describe("ChatItemDropDetails rarity", () => {
  // Bug caught: "Show Details" naming the rarity the card itself keeps off.
  it("leaves the rarity row and its tint off when asked", () => {
    const shown = show({ rarity: "very_rare" });
    expect(shown.text()).toContain("Very Rare");
    const hidden = mount(ChatItemDropDetails, { props: { itemId: "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b", hideRarity: true }, global: { stubs: { RichTextViewer: true } } });
    expect(hidden.text()).toContain("Armor");
    expect(hidden.text()).not.toContain("Rarity");
    expect(hidden.text()).not.toContain("Very Rare");
    expect(hidden.find(".rounded.border").attributes("style") ?? "").not.toContain("--");
  });
});
