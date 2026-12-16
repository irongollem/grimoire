// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CurrencyConfig } from "@/lib/currency/currency";
import AdvisorItemPriceCard from "./AdvisorItemPriceCard.vue";

const h = vi.hoisted(() => ({ bound: true, start: undefined as undefined | { rarity: string; consumable: boolean }, apply: vi.fn(), currency: null as unknown }));
vi.mock("@/ai/ask/useAdvisorTarget", () => ({ useAdvisorTarget: () => ({ bound: computed(() => h.bound), start: () => h.start, apply: h.apply }) }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: ref(h.currency) }) }));

const item = { kind: "advisor", id: 1, advisor: "item-price", target: "t" } as const;
const dollars: CurrencyConfig = { default_key: "dollar", denominations: [{ key: "dollar", name: "Dollar", abbr: "$", value: 1, color: "#0a0", makes_change: true }] };
const mountCard = () => mount(AdvisorItemPriceCard, { props: { item } });

describe("AdvisorItemPriceCard", () => {
  beforeEach(() => {
    h.bound = true;
    h.start = undefined;
    h.currency = DND5E_CURRENCY;
    h.apply.mockReset();
  });

  // Bug caught: the card ignoring the editor's rarity and type, so Advise on price opened on a default rarity.
  it("starts from the open form's rarity and consumable", () => {
    h.start = { rarity: "uncommon", consumable: true };
    const w = mountCard();
    expect(w.get('[data-testid="ask-advisor-headline"]').text()).toBe("Suggested: 200 gp");
  });

  // Bug caught: the consumable box not recomputing the answer.
  it("recomputes when the consumable box changes", async () => {
    h.start = { rarity: "rare", consumable: false };
    const w = mountCard();
    expect(w.get('[data-testid="ask-advisor-headline"]').text()).toBe("Suggested: 4,000 gp");
    await w.get('[data-testid="advisor-item-price-consumable"]').setValue(true);
    expect(w.get('[data-testid="ask-advisor-headline"]').text()).toBe("Suggested: 2,000 gp");
  });

  // Bug caught: Apply writing something other than the suggested price into the form.
  it("applies the suggested price to the open form", async () => {
    h.start = { rarity: "rare", consumable: false };
    const w = mountCard();
    expect(w.get('[data-testid="ask-advisor-apply"]').text()).toBe("Apply to item (4,000 gp)");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(h.apply).toHaveBeenCalledWith("4000 gp");
  });

  // Bug caught: Apply drawn on a card the shelf opened, with no form to write into.
  it("draws no Apply when no form is open", () => {
    h.bound = false;
    expect(mountCard().find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });

  // Bug caught: a gold price quoted in coins the campaign does not have.
  it("shows words and no number, and no Apply, when the coins cannot write the price", () => {
    h.currency = dollars;
    h.start = { rarity: "rare", consumable: false };
    const w = mountCard();
    expect(w.get('[data-testid="ask-advisor-headline"]').text()).toBe("No price to suggest");
    expect(w.text()).not.toMatch(/\d+ gp/);
    expect(w.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });

  // Bug caught: an artifact given a price.
  it("calls an artifact priceless", () => {
    h.start = { rarity: "artifact", consumable: false };
    expect(mountCard().get('[data-testid="ask-advisor-headline"]').text()).toBe("Priceless");
  });
});
