import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PlayerSlotEquipModal from "./PlayerSlotEquipModal.vue";
import type { PartyInventoryItem } from "@/types/inventory.types";

const boots = { id: "b1", name: "Winter Boots" } as PartyInventoryItem;

function open(candidates: PartyInventoryItem[]) {
  return mount(PlayerSlotEquipModal, {
    props: { slot: "feet", slotItem: null, candidates },
    global: { stubs: { teleport: true } },
  });
}

describe("PlayerSlotEquipModal", () => {
  it("tells a player with nothing to wear what goes on the feet and who can fix a miss", () => {
    const text = open([]).text();
    expect(text).toContain("Nothing in your pack fits here. Boots, shoes and slippers go on the feet.");
    expect(text).toContain("your DM can set where it is worn on the item itself");
  });

  it("lists the candidates and shows no explanation when something fits", () => {
    const w = open([boots]);
    expect(w.text()).toContain("Winter Boots");
    expect(w.find('[data-testid="slot-explanation"]').exists()).toBe(false);
  });
});
