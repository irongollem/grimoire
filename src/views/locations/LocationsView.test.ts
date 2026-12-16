// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const open = vi.fn();
const campaign = { canGenerate: true };
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }), useRoute: () => ({ query: {} }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn(), gateQuotaError: vi.fn() }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  usePopulateLocations: () => ({ isPending: ref(false), mutateAsync: vi.fn() }),
  usePopulatePlanarLocations: () => ({ isPending: ref(false), mutateAsync: vi.fn() }),
}));

import LocationsView from "./LocationsView.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const stubs = {
  ListActionButton: { emits: ["click"], template: '<button @click="$emit(\'click\')" />' },
  ListPageLayout: { template: "<div><slot name='actions' /></div>" },
};

describe("LocationsView Generate / Tavern / Shop", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    open.mockClear();
    campaign.canGenerate = true;
  });

  // Bug caught: Tavern/Shop shown at Everything (clutter beside Generate), or Generate left showing below it.
  it("shows Generate at Everything and Tavern and Shop below, never both", () => {
    const on = shallowMount(LocationsView, { global: { stubs } });
    expect(on.html()).toContain('label="Generate"');
    expect(on.find('[data-testid="roll-tavern"]').exists()).toBe(false);
    expect(on.find('[data-testid="roll-shop"]').exists()).toBe(false);
    campaign.canGenerate = false;
    const off = shallowMount(LocationsView, { global: { stubs } });
    expect(off.find('[data-testid="roll-tavern"]').exists()).toBe(true);
    expect(off.find('[data-testid="roll-shop"]').exists()).toBe(true);
    expect(off.html()).not.toContain('label="Generate"');
    // Bug caught: the icon-only phone buttons having no name to show.
    expect(off.get('[data-testid="roll-tavern"]').attributes("mobile-label")).toBe("Tavern");
    expect(off.get('[data-testid="roll-shop"]').attributes("mobile-label")).toBe("Shop");
  });

  // Bug caught: Where dropped, so the rolled tavern is not set in the place the DM has open.
  it("opens the tavern and shop cards set in the selected place", async () => {
    campaign.canGenerate = false;
    useLocationsUiStore().locationsSelectedId = "town-1";
    const w = shallowMount(LocationsView, { global: { stubs } });
    await w.get('[data-testid="roll-tavern"]').trigger("click");
    expect(open).toHaveBeenLastCalledWith("tavern", { inputs: { parent_id: "town-1" } });
    await w.get('[data-testid="roll-shop"]').trigger("click");
    expect(open).toHaveBeenLastCalledWith("shop", { inputs: { parent_id: "town-1" } });
  });

  // Bug caught: a null place sent as parent_id when nothing is selected.
  it("sends no inputs when no place is selected", async () => {
    campaign.canGenerate = false;
    useLocationsUiStore().locationsSelectedId = null;
    const w = shallowMount(LocationsView, { global: { stubs } });
    await w.get('[data-testid="roll-shop"]').trigger("click");
    expect(open).toHaveBeenLastCalledWith("shop", {});
  });
});
