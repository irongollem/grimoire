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

describe("ChatItemDropDetails while unidentified", () => {
  const magic: Partial<Item> = {
    item_type: "wondrous_item", subtype: "Amulet of the Deep", rarity: "very_rare", requires_attunement: true,
    description: "It lets you breathe underwater.", mundane_description: "A green stone on a cord.",
  };
  const open = (unidentified: boolean) => {
    show(magic);
    return mount(ChatItemDropDetails, {
      props: { itemId: "0b1f3c52-6a0e-4f5b-9a55-1c2d3e4f5a6b", unidentified },
      global: { stubs: { WeaponMasteryBadge: true, RichTextViewer: { props: ["content"], template: "<div>{{ content }}</div>" } } },
    });
  };

  // Bug caught: "Show Details" telling a player what an item is before anyone has identified it.
  it("shows only what an unidentified item shows in a pack", () => {
    const text = open(true).text();
    expect(text).toContain("Art object");
    expect(text).toContain("A green stone on a cord.");
    for (const secret of ["breathe underwater", "Very Rare", "Rarity", "Attunement", "Wondrous", "Amulet of the Deep"]) {
      expect(text).not.toContain(secret);
    }
  });

  // Bug caught: the masking applied to the DM or to an identified drop.
  it("shows the whole entry otherwise", () => {
    const text = open(false).text();
    for (const fact of ["breathe underwater", "Very Rare", "Attunement"]) expect(text).toContain(fact);
  });
});
