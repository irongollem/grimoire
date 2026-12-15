import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref } from "vue";

const mocks = vi.hoisted(() => ({
  giveItem: vi.fn(),
  needOrGreed: { value: false },
  openChat: vi.fn(),
  success: vi.fn(),
  campaign: { activeCampaignId: "c1" as string | null },
}));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));

vi.mock("@/composables/campaign/useGiveLoot", () => ({ useGiveLoot: () => ({ giveItem: mocks.giveItem }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => mocks.needOrGreed }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ openChat: mocks.openChat }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: mocks.success }) }));
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref([{ id: "pm1", name: "Bram" }, { id: "pm2", name: "Tarn" }]) }),
}));

import GiveToMenu from "./GiveToMenu.vue";
import { useHotkeys } from "@/composables/useHotkeys";
import type { GiveItemDescriptor } from "@/composables/campaign/useGiveLoot";

const rope: GiveItemDescriptor = { name: "Rope", itemRef: null, rarity: "mundane", imageUrl: null, description: null, isContainer: false, quantity: 3 };

const buttons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'));
const button = (text: string) => buttons().find((b) => b.textContent?.includes(text));
const quantityShown = () => document.body.querySelector("output")?.textContent?.trim();

async function openMenu(props: Partial<InstanceType<typeof GiveToMenu>["$props"]> = {}, slots: Record<string, string> = {}) {
  const wrapper = mount(GiveToMenu, { props: { item: rope, ...props }, slots, attachTo: document.body });
  await wrapper.get("button").trigger("click");
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  mocks.giveItem.mockReset().mockResolvedValue(true);
  mocks.needOrGreed.value = false;
  mocks.openChat.mockReset();
  mocks.success.mockReset();
  mocks.campaign.activeCampaignId = "c1";
});
afterEach(() => { document.body.innerHTML = ""; });

describe("GiveToMenu", () => {
  // Fails if the rule gate is dropped: a table that does not use Need or Greed would be offered a roll the server refuses.
  it.each([[false, false], [true, true]])("Roll Need or Greed is offered only when the rule is on (rule on: %s)", async (on, shown) => {
    mocks.needOrGreed.value = on;
    await openMenu();
    expect(button("Roll Need or Greed") !== undefined).toBe(shown);
  });

  // Fails if the count does not start from the item's quantity.
  it("How many starts at the item's quantity", async () => {
    await openMenu();
    expect(quantityShown()).toBe("3");
  });

  // Fails if a pack row can be given more than it holds: the server would refuse, or hand out what is not there.
  it("a pack row cannot be raised above what it holds, nor below one", async () => {
    await openMenu({ item: { ...rope, quantity: 2, source: { kind: "party", id: "r1" } } });
    const plus = document.body.querySelector<HTMLButtonElement>('[aria-label="One more"]');
    expect(plus?.disabled).toBe(true);
    const minus = document.body.querySelector<HTMLButtonElement>('[aria-label="One fewer"]');
    minus?.click();
    minus?.click();
    await flushPromises();
    expect(quantityShown()).toBe("1");
    expect(minus?.disabled).toBe(true);
  });

  // Fails if the hero tapped or the chosen count is not what reaches the give.
  it("tapping a hero gives the chosen count straight to them, closes and says so", async () => {
    const wrapper = await openMenu();
    document.body.querySelector<HTMLButtonElement>('[aria-label="One fewer"]')?.click();
    await flushPromises();
    button("Tarn")?.click();
    await flushPromises();
    expect(mocks.giveItem).toHaveBeenCalledWith(rope, { mode: "hero", memberId: "pm2" }, 2);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.success).toHaveBeenCalledWith("Given to Tarn");
    // The count is what a list holding the item takes off.
    expect(wrapper.emitted("given")).toEqual([[2]]);
  });

  // Fails if a refused give closes the menu or claims success: the DM would believe the loot went out.
  it("a refused give keeps the menu open and emits nothing", async () => {
    mocks.giveItem.mockResolvedValue(false);
    const wrapper = await openMenu();
    button("Free to grab")?.click();
    await flushPromises();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(wrapper.emitted("given")).toBeUndefined();
    expect(mocks.success).not.toHaveBeenCalled();
  });

  // Fails if free and stash share an outcome: the DM is told what actually happened.
  it.each([["Free to grab", "free", "Dropped to the table"], ["Party stash", "stash", "Added to the party stash"]])("%s gives mode %s and says %s", async (label, mode, said) => {
    await openMenu();
    button(label)?.click();
    await flushPromises();
    expect(mocks.giveItem).toHaveBeenCalledWith(rope, { mode }, 3);
    expect(mocks.success).toHaveBeenCalledWith(said);
  });

  // Fails if the menu offers the place the row already is: the server refuses it, and the DM is told off for a button we drew.
  it.each([
    ["a hero's row", "pm2", "Tarn", "Party stash"],
    ["a stash row", null, "Party stash", "Tarn"],
  ])("does not offer %s back to where it is", async (_name, holderId, hidden, kept) => {
    await openMenu({ item: { ...rope, source: { kind: "party", id: "r1", holderId } } });
    expect(button(hidden)).toBeUndefined();
    expect(button(kept)).toBeDefined();
  });

  // Fails if the extra slot is not rendered inside the panel: the vault's Quality and base choice would vanish.
  it("renders the extra slot at the top of the panel", async () => {
    await openMenu({}, { extra: "<span data-testid='x'>Quality</span>" });
    expect(document.body.querySelector('[role="dialog"] [data-testid="x"]')).not.toBeNull();
  });

  // Fails if a blocked menu still gives: the vault would hand out an entry with no base chosen (#1359).
  it("a blocked menu opens but gives nothing", async () => {
    await openMenu({ blocked: true });
    expect(button("Free to grab")?.disabled).toBe(true);
    expect(button("Bram")?.disabled).toBe(true);
  });

  // Fails if a fight's loot can be given more often than the fight holds it.
  it("a capped item cannot be raised above its cap", async () => {
    await openMenu({ item: { ...rope, quantity: 2, cap: 2 } });
    expect(document.body.querySelector<HTMLButtonElement>('[aria-label="One more"]')?.disabled).toBe(true);
  });

  // Fails if the menu opens with nowhere to give to: the give would only fail after the tap.
  it("is disabled with the reason written out when no campaign is open", async () => {
    mocks.campaign.activeCampaignId = null;
    const wrapper = await openMenu();
    expect(wrapper.get("button").attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Open a campaign to give this.");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  // Fails if Escape reaches the dialog the menu was opened from (both close), or focus is left behind.
  it("Escape closes the menu alone and returns to its button", async () => {
    const beneath = vi.fn();
    const scope = effectScope();
    scope.run(() => useHotkeys([{ combo: "escape", description: "Close the sheet", handler: beneath }], { layer: "overlay" }));
    const wrapper = await openMenu();
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(document.activeElement).toBe(dialog);
    dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(beneath).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(wrapper.get("button").element);
    scope.stop();
  });

  // Fails if two quick taps both go through: two copies would be handed out.
  it("two quick taps give once", async () => {
    mocks.giveItem.mockReturnValue(new Promise(() => {}));
    await openMenu();
    const free = button("Free to grab");
    free?.click();
    free?.click();
    await flushPromises();
    expect(mocks.giveItem).toHaveBeenCalledOnce();
  });
});
