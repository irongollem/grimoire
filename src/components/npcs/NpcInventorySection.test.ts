import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NpcInventorySection from "./NpcInventorySection.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";

const mocks = vi.hoisted(() => ({ remove: vi.fn(), lookingUp: false, held: new Map<string, unknown>() }));

vi.mock("@/composables/items/useNpcInventory", async () => {
  const { ref } = await import("vue");
  return {
    useNpcInventory: () => ({ data: ref([{ id: "row-1", npc_id: "n1", item_id: null, library_item_id: "srd_wand", base_library_item_id: null, name: "Wand", quantity: 2, notes: null }]) }),
    useAddNpcInventoryItem: () => ({ mutateAsync: vi.fn() }),
    useRemoveNpcInventoryItem: () => ({ mutateAsync: mocks.remove }),
  };
});
vi.mock("@/composables/items/useItemIndex", async () => {
  const { ref } = await import("vue");
  return { useItemIndex: () => ({ data: ref([]) }) };
});
vi.mock("@/composables/items/useItemsByIds", async () => {
  const { computed } = await import("vue");
  return { useItemsByIds: () => ({ data: computed(() => mocks.held), isLoading: computed(() => mocks.lookingUp) }) };
});
vi.mock("@/composables/items/useHeldName", async () => {
  const { ref } = await import("vue");
  return { useHeldName: () => ref(null) };
});

const wand = { id: "srd_wand", rarity: "rare", tags: [], image_url: "true.png", description: "True", mundane_image_url: "stick.png", mundane_description: "A stick" };

const render = () =>
  mount(NpcInventorySection, {
    props: { npcId: "n1", npcName: "The Stranger" },
    global: { stubs: { GiveToMenu: true, EntityCombobox: true, AppButton: true, BasePicker: true } },
  });
const menu = (wrapper: ReturnType<typeof render>) => wrapper.findComponent(GiveToMenu);

beforeEach(() => {
  mocks.remove.mockReset();
  mocks.lookingUp = false;
  mocks.held = new Map([["srd_wand", wand]]);
});

describe("NpcInventorySection: Give to…", () => {
  // Fails if the library reference is read from item_id, the true name leaks as sender, the pack row is not named
  // as the source, or the rarity and mundane face are not passed (a rare item would be announced as what it is).
  it("hands the menu the pack row, its real item and the players' name for the NPC", () => {
    expect(menu(render()).props("item")).toMatchObject({
      name: "Wand",
      itemRef: "srd_wand",
      rarity: "rare",
      mundaneImageUrl: "stick.png",
      mundaneDescription: "A stick",
      quantity: 2,
      source: { kind: "npc", id: "row-1" },
      senderName: "The Stranger",
    });
  });

  // Fails if the row is deleted here too: the server already consumed what was given, so this would eat the rest.
  it("removes nothing itself after a give", async () => {
    const wrapper = render();
    menu(wrapper).vm.$emit("given", 1);
    await flushPromises();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  // Fails if the menu works before the item is read: its rarity is unknown and a mundane item arrives unidentified.
  it.each([
    [true, false, true],
    [true, true, false],
    [false, false, false],
  ])("is held back only while the item is still being read (loading: %s, already known: %s)", (loading, known, disabled) => {
    mocks.lookingUp = loading;
    if (!known) mocks.held = new Map();
    expect(menu(render()).props("disabled")).toBe(disabled);
  });
});
