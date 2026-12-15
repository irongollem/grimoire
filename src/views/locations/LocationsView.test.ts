// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";
import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import LocationsView from "./LocationsView.vue";

const mocks = vi.hoisted(() => ({ openFirstMatch: vi.fn(), query: {} as Record<string, string>, replace: vi.fn(), push: vi.fn() }));
const openFirstMatch = mocks.openFirstMatch;

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: mocks.query }),
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));
vi.mock("@/components/locations/NoticeBoardsList.vue", () => ({ default: { render: () => h("div", { "data-boards": "" }) } }));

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
  usePopulateLocations: () => ({ isPending: { value: false } }),
  usePopulatePlanarLocations: () => ({ isPending: { value: false } }),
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

describe("LocationsView tabs", () => {
  const mountView = () =>
    mount(LocationsView, {
      global: {
        plugins: [createPinia()],
        stubs: {
          ListPageLayout: { template: "<div><slot name='actions' /><slot name='filters' /><slot /></div>" },
          ListFilterBar: { template: "<div><slot /></div>" },
          ListFilterSelect: true,
          ListCreateButton: true,
          ListLayoutToggle: true,
        },
      },
    });
  beforeEach(() => {
    mocks.query = {};
    vi.clearAllMocks();
  });

  it("opens the boards tab from ?tab=notice-boards", () => {
    mocks.query = { tab: "notice-boards" };
    expect(mountView().find("[data-boards]").exists()).toBe(true);
  });

  // Bug: a place link carrying a stale tab landing on the boards list instead of the place.
  it("a place in the address wins over the tab", () => {
    mocks.query = { tab: "notice-boards", at: "inn-1" };
    expect(mountView().find("[data-boards]").exists()).toBe(false);
  });

  // Bug: the boards tab keeping the open place, so Back/refresh bounces to the Places tab.
  it("switching to boards drops at and edit and keeps other keys; back to Places clears only the tab", async () => {
    mocks.query = { at: "inn-1", edit: "true", q: "x" };
    const w = mountView();
    await w.findAll("button").find((b) => b.text() === "Notice boards")!.trigger("click");
    expect(mocks.replace).toHaveBeenCalledWith({ query: { q: "x", tab: "notice-boards" } });
    mocks.query = { tab: "notice-boards", q: "x" };
    const w2 = mountView();
    await w2.findAll("button").find((b) => b.text() === "Places")!.trigger("click");
    expect(mocks.replace).toHaveBeenLastCalledWith({ query: { q: "x" } });
  });
});
