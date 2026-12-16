import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import EncounterLoot from "./EncounterLoot.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import GiveToMenu from "@/components/items/GiveToMenu.vue";
import GiveCoinsDialog from "@/components/party/GiveCoinsDialog.vue";
import type { Item } from "@/types/item.types";
import type { RewardCurrencyPool } from "@/types/quest.types";

const rope = { id: "rope", name: "Rope", rarity: "mundane", tags: [] } as unknown as Item;

const render = (currencyPools: RewardCurrencyPool[] = []) =>
  mount(EncounterLoot, {
    props: { itemIds: ["rope", "rope", "rope"], currencyPools, allItems: [], storedItems: [rope] },
    global: { stubs: { GiveToMenu: true, GiveCoinsDialog: true, CoinInput: true, EntityCombobox: true, RouterLink: true } },
  });
const giveCoins = (wrapper: ReturnType<typeof render>) =>
  wrapper.findAllComponents(AppButton).filter((b) => b.props("label") === "Give coins…");

describe("EncounterLoot: giving loot away", () => {
  // Fails if the row offers one instead of its stack, or reports the wrong id or count: the wrong loot would be struck off.
  it("offers the row's whole stack and reports how many were given", () => {
    const wrapper = render();
    const menu = wrapper.findComponent(GiveToMenu);
    expect(menu.props("item")).toMatchObject({ itemRef: "rope", quantity: 3 });
    menu.vm.$emit("given", 2);
    expect(wrapper.emitted("given-item")).toEqual([[{ id: "rope", count: 2 }]]);
  });

  // Fails if the dialog gets another pool's coins, loses the label, or stays open after closing.
  it("opens Give coins with exactly the tapped pool's coins, and closes it", async () => {
    const wrapper = render([
      { id: "p1", label: "Purse", coins: { sp: 4 } },
      { id: "p2", label: "Iron Chest", coins: { gp: 12, sp: 3 } },
    ]);
    const dialog = wrapper.findComponent(GiveCoinsDialog);
    expect(dialog.props("open")).toBe(false);
    await giveCoins(wrapper)[1]!.trigger("click");
    expect(dialog.props()).toMatchObject({ open: true, coins: { gp: 12, sp: 3 }, label: "Iron Chest" });
    dialog.vm.$emit("close");
    await wrapper.vm.$nextTick();
    expect(dialog.props("open")).toBe(false);
  });

  // Fails if an empty pool can be given: the dialog would have nothing to hand over.
  it("cannot give an empty pool", () => {
    expect(giveCoins(render([{ id: "p1", label: "", coins: {} }]))[0]!.props("disabled")).toBe(true);
  });
});
