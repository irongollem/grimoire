// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const open = vi.fn();
const campaign = { canGenerate: true, activeCampaign: { current_location_id: "place-1" } as { current_location_id: string | null } };
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }), useRoute: () => ({ query: {} }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/composables/quests/useQuests", () => ({ useQuests: () => ({ data: ref([]) }) }));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/composables/useListLayout", () => ({ useListLayout: () => ref("grid") }));

import EncountersView from "./EncountersView.vue";

const stubs = { ListActionButton: { emits: ["click"], template: '<button data-testid="generate" @click="$emit(\'click\')" />' }, ListPageLayout: { template: "<div><slot name='actions' /></div>" } };

describe("EncountersView Generate", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    open.mockClear();
    campaign.activeCampaign = { current_location_id: "place-1" };
  });

  // Bug caught: the card opening with Where empty, so the encounter was rolled from nowhere instead of where the party is.
  it("opens the encounter's card set where the party is", async () => {
    const w = shallowMount(EncountersView, { global: { stubs } });
    await w.get('[data-testid="generate"]').trigger("click");
    expect(open).toHaveBeenCalledWith("encounter", { inputs: { location_id: "place-1" } });
  });

  // Bug caught: a null place sent as an input, which the card would read as a place.
  it("names no place when the party has none", async () => {
    campaign.activeCampaign = { current_location_id: null };
    const w = shallowMount(EncountersView, { global: { stubs } });
    await w.get('[data-testid="generate"]').trigger("click");
    expect(open).toHaveBeenCalledWith("encounter", {});
  });

  // Bug caught: Roll shown beside Generate at Everything (two buttons), or Generate left showing below it.
  it("shows exactly one of Generate and Roll, by canGenerate", () => {
    campaign.canGenerate = true;
    const on = shallowMount(EncountersView, { global: { stubs } });
    expect(on.find('[data-testid="generate"]').exists()).toBe(true);
    expect(on.find('[data-testid="wilderness-roll"]').exists()).toBe(false);
    campaign.canGenerate = false;
    const off = shallowMount(EncountersView, { global: { stubs } });
    expect(off.find('[data-testid="generate"]').exists()).toBe(false);
    expect(off.find('[data-testid="wilderness-roll"]').exists()).toBe(true);
    campaign.canGenerate = true;
  });

  // Bug caught: Roll opening the AI encounter card, or without the party's place.
  it("Roll opens the wilderness card set where the party is, and names no place when none", async () => {
    campaign.canGenerate = false;
    const w = shallowMount(EncountersView, { global: { stubs } });
    await w.get('[data-testid="wilderness-roll"]').trigger("click");
    expect(open).toHaveBeenCalledWith("wilderness", { inputs: { location_id: "place-1" } });
    campaign.activeCampaign = { current_location_id: null };
    const w2 = shallowMount(EncountersView, { global: { stubs } });
    await w2.get('[data-testid="wilderness-roll"]').trigger("click");
    expect(open).toHaveBeenLastCalledWith("wilderness", {});
    campaign.canGenerate = true;
  });
});
