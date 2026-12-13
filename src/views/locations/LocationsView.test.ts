// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import LocationsView from "./LocationsView.vue";

const openFirstMatch = vi.hoisted(() => vi.fn());

vi.mock("@/components/locations/atlas/AtlasExplorer.vue", async () => {
  const { defineComponent } = await import("vue");
  return {
    default: defineComponent({
      setup(_, { expose }) {
        expose({ openFirstMatch });
        return () => null;
      },
    }),
  };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ isAiEnabled: false }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  usePopulateLocations: () => ({}),
  usePopulatePlanarLocations: () => ({}),
}));
vi.mock("@/composables/billing/useCreateGate", () => ({ useCreateGate: () => ({}) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({}) }));
vi.mock("@/components/common/overlays/PaywallModal.vue", () => ({ default: { render: () => null } }));

describe("LocationsView search box", () => {
  it("opens the first match on Enter, but not on the Enter that ends an IME composition", async () => {
    const wrapper = mount(LocationsView, {
      global: {
        plugins: [createPinia()],
        stubs: {
          ListPageLayout: { template: "<div><slot name='filters' /><slot /></div>" },
          ListFilterBar: { template: "<div><slot /></div>" },
          ListFilterSelect: true,
        },
      },
    });
    const input = wrapper.find("input");

    await input.trigger("keydown", { key: "Enter", isComposing: true });
    expect(openFirstMatch).not.toHaveBeenCalled();
    await input.trigger("keydown", { key: "Enter" });
    expect(openFirstMatch).toHaveBeenCalledOnce();
  });
});
