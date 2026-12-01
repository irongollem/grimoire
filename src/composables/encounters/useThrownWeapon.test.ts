import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyInventoryItem } from "@/types/inventory.types";

const mocks = vi.hoisted(() => ({ sendItemDrop: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendItemDrop: mocks.sendItemDrop }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/items/usePartyInventory", () => ({
  useUpdateInventoryItem: () => ({ mutate: mocks.update, mutateAsync: mocks.update }),
  useRemoveInventoryItem: () => ({ mutate: mocks.remove, mutateAsync: mocks.remove }),
}));

import { useThrownWeapon } from "./useThrownWeapon";

describe("throwing a weapon held on a base (#1359)", () => {
  beforeEach(() => vi.clearAllMocks());

  // Bug caught: the drop on the ground carrying the entry alone, so picking a thrown Flame Tongue handaxe up again gave an
  // entry with no base (or a different weapon).
  it("drops it under the whole reference", async () => {
    const axe = { id: "a1", name: "Flame Tongue", quantity: 2, item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_handaxe", quality: "standard" } as PartyInventoryItem;
    await useThrownWeapon().throwWeapon(axe, null);
    expect(mocks.sendItemDrop.mock.calls[0][1]).toBe("srd_flame_tongue@srd_handaxe");
  });

  // Bug caught (#1372): the drop not saying who was attuned, so the weapon came back without its magic.
  it("says who stays attuned to it", async () => {
    const axe = { id: "a1", name: "Flame Tongue", quantity: 1, item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_handaxe", quality: "standard", is_attuned: true, carried_by: "pm-1" } as PartyInventoryItem;
    await useThrownWeapon().throwWeapon(axe, null);
    expect(mocks.sendItemDrop.mock.calls[0][4]).toMatchObject({ attunedMemberId: "pm-1" });
  });
});
