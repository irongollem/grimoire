import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";

const mocks = vi.hoisted(() => ({
  sendCurrencyDrop: vi.fn(),
  splitCoins: vi.fn(),
  giveCoinsTo: vi.fn(),
  reportChatFailure: vi.fn(),
  success: vi.fn(),
  heroes: 6,
}));

vi.mock("@/composables/campaign/useCampaignMessages", () => ({
  useCampaignMessages: () => ({ sendCurrencyDrop: mocks.sendCurrencyDrop, splitCoins: mocks.splitCoins, giveCoinsTo: mocks.giveCoinsTo }),
  wholeCoins: (c: Record<string, number>) => Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0)),
}));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: mocks.reportChatFailure }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: mocks.success, error: vi.fn() }) }));
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref(Array.from({ length: mocks.heroes }, (_, i) => ({ id: `pm${i}`, name: `Hero ${i}` }))) }),
}));

import GiveCoinsDialog from "./GiveCoinsDialog.vue";

const body = () => document.body.textContent ?? "";
const button = (text: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes(text));
async function openWith(amount: number) {
  const wrapper = mount(GiveCoinsDialog, { props: { open: true }, attachTo: document.body });
  await flushPromises();
  const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Amount"]');
  if (!input) throw new Error("no amount field");
  input.value = String(amount);
  input.dispatchEvent(new Event("input"));
  await flushPromises();
  return wrapper;
}
const radio = (title: string) => Array.from(document.body.querySelectorAll<HTMLLabelElement>("label")).find((l) => l.textContent?.includes(title))?.querySelector("input");

beforeEach(() => {
  setActivePinia(createPinia());
  mocks.heroes = 6;
  for (const f of [mocks.sendCurrencyDrop, mocks.splitCoins, mocks.giveCoinsTo, mocks.reportChatFailure, mocks.success]) f.mockReset();
  mocks.splitCoins.mockResolvedValue(undefined);
  mocks.sendCurrencyDrop.mockResolvedValue(undefined);
  mocks.giveCoinsTo.mockResolvedValue(undefined);
});
afterEach(() => { document.body.innerHTML = ""; });

describe("GiveCoinsDialog", () => {
  // Fails if the split text is not computed per hero, or the remainder line is missing: 125 / 6 is 20 each, 5 over.
  it("says what a split does, with the remainder staying with the DM", async () => {
    await openWith(125);
    expect(body()).toContain("20 gp each to 6 heroes, straight into their purses");
    expect(body()).toContain("125 gp split 6 ways is 20 gp each, 5 gp left over");
    expect(button("Give 125 gp")).toBeDefined();
  });

  // Fails if the remainder line shows when everything divides.
  it("has no leftover line when the split is exact", async () => {
    await openWith(120);
    expect(body()).toContain("20 gp each");
    expect(body()).not.toContain("left over");
  });

  // Fails if the picked coin tab is ignored and everything goes out as gold.
  it("the coin tab names the coin that is given", async () => {
    await openWith(60);
    button("sp")?.click();
    await flushPromises();
    button("Give 60 sp")?.click();
    await flushPromises();
    expect(mocks.splitCoins).toHaveBeenCalledWith({ sp: 60 }, undefined);
  });

  // Fails if a split too small to give anyone a coin can still be sent.
  it("a split that gives each hero nothing cannot be sent", async () => {
    await openWith(2);
    expect(body()).toContain("Too little to split");
    expect(button("Give 2 gp")?.disabled).toBe(true);
  });

  // Fails if a party of none can be split: there is nobody to hold the coin.
  it("with no heroes the split cannot be sent", async () => {
    mocks.heroes = 0;
    await openWith(10);
    expect(button("Give 10 gp")?.disabled).toBe(true);
  });

  // Fails if the choice is not routed: each way reaches a different RPC.
  it("Give goes to split_coins by default and closes", async () => {
    const wrapper = await openWith(120);
    button("Give 120 gp")?.click();
    await flushPromises();
    expect(mocks.splitCoins).toHaveBeenCalledWith({ gp: 120 }, undefined);
    expect(mocks.sendCurrencyDrop).not.toHaveBeenCalled();
    expect(wrapper.emitted("given")).toHaveLength(1);
    expect(mocks.success).toHaveBeenCalledWith("Coins given");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("one pile posts the pile for the first to take", async () => {
    await openWith(120);
    radio("One pile")?.click();
    await flushPromises();
    button("Give 120 gp")?.click();
    await flushPromises();
    expect(mocks.sendCurrencyDrop).toHaveBeenCalledWith({ gp: 120 }, undefined);
  });

  // Fails if "To one hero" can be sent without choosing the hero.
  it("to one hero waits for a hero, then gives to that hero", async () => {
    await openWith(120);
    radio("To one hero")?.click();
    await flushPromises();
    expect(button("Give 120 gp")?.disabled).toBe(true);
    const select = document.body.querySelector("select") as HTMLSelectElement;
    select.value = "pm3";
    select.dispatchEvent(new Event("change"));
    await flushPromises();
    button("Give 120 gp")?.click();
    await flushPromises();
    expect(mocks.giveCoinsTo).toHaveBeenCalledWith("pm3", { gp: 120 }, undefined);
  });

  // Fails if a refused give closes the dialog: the DM would think the coin went out.
  it("a refused give is reported and the dialog stays open", async () => {
    mocks.splitCoins.mockRejectedValue(new Error("Not authorized"));
    const wrapper = await openWith(120);
    button("Give 120 gp")?.click();
    await flushPromises();
    expect(mocks.reportChatFailure).toHaveBeenCalledOnce();
    expect(mocks.success).not.toHaveBeenCalled();
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  // Fails if an empty amount can be sent as a pile: the card in chat would hold nothing.
  it("one pile with no amount cannot be sent", async () => {
    await openWith(0);
    radio("One pile")?.click();
    await flushPromises();
    expect(button("Give")?.disabled).toBe(true);
  });

  // Fails if two quick taps both go through: the party would be paid twice.
  it("two quick taps give once", async () => {
    mocks.splitCoins.mockReturnValue(new Promise(() => {}));
    await openWith(120);
    const give = button("Give 120 gp");
    give?.click();
    give?.click();
    await flushPromises();
    expect(mocks.splitCoins).toHaveBeenCalledOnce();
  });

  // Fails if a pool's mixed coins are collapsed to the typed amount and coin, or its label is lost on any of the three ways.
  it.each([
    ["Split between", "splitCoins"],
    ["One pile", "sendCurrencyDrop"],
    ["To one hero", "giveCoinsTo"],
  ] as const)("given coins go out exactly as they are through %s", async (way, rpc) => {
    const coins = { gp: 120, sp: 6 };
    mount(GiveCoinsDialog, { props: { open: true, coins, label: "Iron Chest" }, attachTo: document.body });
    await flushPromises();
    expect(document.body.querySelector('input[aria-label="Amount"]')).toBeNull();
    expect(body()).toContain("Iron Chest: 120 gp");
    radio(way)?.click();
    await flushPromises();
    const select = document.body.querySelector("select");
    if (select) {
      select.value = "pm3";
      select.dispatchEvent(new Event("change"));
      await flushPromises();
    }
    button("Give 120 gp")?.click();
    await flushPromises();
    const expected = rpc === "giveCoinsTo" ? ["pm3", coins, "Iron Chest"] : [coins, "Iron Chest"];
    expect(mocks[rpc]).toHaveBeenCalledWith(...expected);
  });

  // Fails if the last amount survives into the next opening, one tap from being paid again.
  it("reopens empty", async () => {
    const wrapper = await openWith(120);
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await flushPromises();
    expect(document.body.querySelector<HTMLInputElement>('input[aria-label="Amount"]')?.value).toBe("");
  });
});
