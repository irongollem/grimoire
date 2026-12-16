// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CurrencyConfig } from "@/lib/currency/currency";
import AdvisorTreasureBudgetCard from "./AdvisorTreasureBudgetCard.vue";

const state = vi.hoisted(() => ({ currency: null as unknown as CurrencyConfig, levels: [] as number[], open: vi.fn() }));
vi.mock("@/composables/currency/useCurrency", () => ({ useCurrency: () => ({ currency: computed(() => state.currency) }) }));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: computed(() => state.levels.map((level) => ({ level }))) }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: state.open }) }));

const item = { kind: "advisor" as const, id: 1, advisor: "treasure-budget" as const, target: null };
const mountCard = () => mount(AdvisorTreasureBudgetCard, { props: { item } });
const headline = (w: ReturnType<typeof mountCard>) => w.get('[data-testid="ask-advisor-headline"]').text();

describe("AdvisorTreasureBudgetCard", () => {
  beforeEach(() => {
  setActivePinia(createPinia());
    state.currency = DND5E_CURRENCY;
    state.levels = [];
    state.open.mockClear();
  });

  // Bug caught: the headline built from the wrong tier or the wrong coin.
  it("a tier 1 hoard reads 50 gp and 1 to 3 items", () => {
    expect(headline(mountCard())).toBe("About 50 gp and 1 to 3 items");
  });

  // Bug caught: the party's level ignored, so a level 12 table starts on tier 1.
  it("starts on the party's tier", () => {
    state.levels = [12, 12, 13];
    const w = mountCard();
    expect(headline(w)).toBe("About 5,000 gp and 2 to 5 items");
    expect(w.get('[data-testid="advisor-treasure-party"]').text()).toContain("level 12");
  });

  // Bug caught: the pick overridden by the party, or the individual switch ignored.
  it("an individual is smaller than the hoard and has no Roll a hoard", async () => {
    const w = mountCard();
    await w.get('[data-testid="advisor-treasure-tier"] select').setValue("2");
    expect(headline(w)).toBe("About 500 gp and 1 to 4 items");
    const individual = w.findAll('[data-testid="advisor-treasure-kind"] button').find((b) => b.text() === "Individual")!;
    await individual.trigger("click");
    expect(headline(w)).toBe("About 50 gp");
    expect(w.find('[data-testid="advisor-treasure-roll"]').exists()).toBe(false);
    expect(w.text()).toContain("no Individual hoard card");
  });

  // Bug caught: a set with no price coin printing a made-up number.
  it("shows no coin number when the coins cannot be written", () => {
    state.currency = { default_key: "gp", denominations: [] };
    const w = mountCard();
    expect(headline(w)).toBe("About 1 to 3 items");
    expect(w.text()).not.toMatch(/\d+ gp/);
  });

  // Bug caught: Roll a hoard opening the wrong card, or not carrying the tier.
  it("Roll a hoard opens the Hoard card with that tier and nothing else", async () => {
    state.levels = [8];
    await mountCard().get('[data-testid="advisor-treasure-roll"]').trigger("click");
    expect(state.open).toHaveBeenCalledWith("hoard", { inputs: { tier: "2" } });
  });
});
