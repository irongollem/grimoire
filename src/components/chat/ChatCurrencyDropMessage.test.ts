import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import ChatCurrencyDropMessage from "./ChatCurrencyDropMessage.vue";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CurrencyDropMetadata } from "@/types/chat.types";

vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: ref(DND5E_CURRENCY) }) }));

const pile: CurrencyDropMetadata = {
  label: null,
  coins: { gp: 120 },
  claimed_by_user_id: null,
  claimed_by_name: null,
  claimed_party_member_id: null,
};
const heroes = (n: number) => Array.from({ length: n }, (_, i) => ({ party_member_id: `pm${i}`, name: `Hero ${i}` }));
const split = (n: number, remainder: Record<string, number> = {}): CurrencyDropMetadata => ({
  ...pile,
  claimed_by_user_id: "dm",
  claimed_by_name: "Dungeon Master",
  split: { share: { gp: 20 }, remainder, members: heroes(n), acks: [] },
});

const render = (meta: CurrencyDropMetadata) =>
  mount(ChatCurrencyDropMessage, { props: { messageId: "m1", meta, senderName: "DM", canClaim: true, timeLabel: "now" } });

describe("ChatCurrencyDropMessage", () => {
  // Bug caught: a split shown as the DM adding the pile to their own purse, or offered to claim again.
  it("says who got what for a split, with no claim and no 'added by'", () => {
    const wrapper = render(split(6, { gp: 5 }));
    expect(wrapper.text()).toContain("20 gp to each of 6 heroes, straight into their purses");
    expect(wrapper.text()).toContain("5 gp stayed with the DM");
    expect(wrapper.text()).not.toContain("Added to purse");
    expect(wrapper.find("button").exists()).toBe(false);
  });

  // Bug caught: an empty remainder printed as a line about nothing.
  it("leaves the remainder line out when the split came out even", () => {
    expect(render(split(1)).text()).toContain("20 gp to 1 hero, straight into their purse");
    expect(render(split(6)).text()).not.toContain("stayed with the DM");
  });

  // Bug caught: the split branch swallowing an ordinary pile's claim.
  it("still lets an unclaimed pile be added to a purse", async () => {
    const wrapper = render(pile);
    await wrapper.find("button").trigger("click");
    expect(wrapper.emitted("claim-currency")).toEqual([[{ messageId: "m1" }]]);
  });
});
