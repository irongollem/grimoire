import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { provideRowLoot, rowGiveDescriptor, useRowLoot } from "./rowLoot";
import type { PartyInventoryItem } from "@/types/inventory.types";
import type { Item } from "@/types/item.types";

const mocks = vi.hoisted(() => ({ isDM: true, playingAs: false }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: mocks.isDM }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ playingAs: mocks.playingAs }) }));

const row = {
  id: "r1", name: "Odd Blade", item_id: null, library_item_id: "srd_blade", base_library_item_id: "srd_sword",
  quantity: 2, quality: "fine", is_container: false, is_identified: false,
} as PartyInventoryItem;
const item = {
  rarity: "rare", image_url: "true.png", description: "A true blade", mundane_image_url: "plain.png", mundane_description: "A sword",
} as unknown as Item;

function lootSeenByARow() {
  let seen: unknown;
  const Row = defineComponent({
    setup() {
      const loot = useRowLoot(() => row);
      return () => {
        seen = loot.value;
        return null;
      };
    },
  });
  mount(defineComponent({
    setup() {
      provideRowLoot(() => item);
      return () => h(Row);
    },
  }));
  return seen;
}

beforeEach(() => {
  mocks.isDM = true;
  mocks.playingAs = false;
});

describe("rowGiveDescriptor", () => {
  // Fails if the whole reference, the row as source, or the identification is dropped, or the mundane face is swapped for the true one.
  it("names the row as the source and keeps both faces of an unidentified item apart", () => {
    expect(rowGiveDescriptor(row, item)).toMatchObject({
      itemRef: "srd_blade@srd_sword",
      source: { kind: "party", id: "r1", holderId: row.carried_by },
      isIdentified: false,
      imageUrl: "true.png",
      mundaneImageUrl: "plain.png",
      description: "A true blade",
      mundaneDescription: "A sword",
      quantity: 2,
    });
  });
});

describe("provideRowLoot", () => {
  // Fails if either half of the gate goes: a player, or a DM playing a character, would be handed the DM's menu.
  it.each([
    ["the DM", true, false, true],
    ["a player", false, false, false],
    ["a DM playing a character", true, true, false],
  ])("gives loot to %s: %#", (_who, isDM, playingAs, offered) => {
    mocks.isDM = isDM;
    mocks.playingAs = playingAs;
    expect(lootSeenByARow() !== null).toBe(offered);
  });
});
