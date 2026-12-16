// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { h, ref } from "vue";
import { mount, shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const mocks = vi.hoisted(() => ({
  openFirstMatch: vi.fn(),
  query: {} as Record<string, string>,
  replace: vi.fn(),
  push: vi.fn(),
  open: vi.fn(),
  campaign: { canGenerate: true },
  populate: vi.fn(() => Promise.resolve(1)),
  planar: vi.fn(() => Promise.resolve(1)),
}));
const openFirstMatch = mocks.openFirstMatch;
const open = mocks.open;
const campaign = mocks.campaign;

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
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/composables/locations/useLocations", () => ({
  usePopulateLocations: () => ({ isPending: ref(false), mutateAsync: mocks.populate }),
  usePopulatePlanarLocations: () => ({ isPending: ref(false), mutateAsync: mocks.planar }),
}));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn(), gateQuotaError: vi.fn() }),
}));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: mocks.open }) }));
vi.mock("@/components/common/overlays/PaywallModal.vue", () => ({ default: { render: () => null } }));

import LocationsView from "./LocationsView.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

const stubs = {
  ListActionButton: { emits: ["click"], template: '<button @click="$emit(\'click\')" />' },
  ListPageLayout: { template: "<div><slot name='actions' /></div>" },
};

describe("LocationsView Generate / Tavern / Shop", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.query = {};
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

describe("LocationsView Populate menu", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.query = {};
    mocks.populate.mockClear();
    mocks.planar.mockClear();
  });
  const menuStubs = { ...stubs, OverflowMenu: { props: ["items"], emits: ["select"], template: "<div data-testid='populate-menu' />" } };

  // Bug caught: the folded menu (a narrow header: a phone, or the side dock open) offering an entry that does nothing,
  // or one entry running the other's populate.
  it("runs the same populate as each button from the narrow header's menu", async () => {
    const w = shallowMount(LocationsView, { global: { stubs: menuStubs } });
    const menu = w.getComponent('[data-testid="populate-menu"]');
    expect((menu.props("items") as { key: string; label: string }[]).map((i) => i.label)).toEqual(["Populate Planes", "Populate Setting"]);
    menu.vm.$emit("select", "planes");
    expect(mocks.planar).toHaveBeenCalledTimes(1);
    expect(mocks.populate).not.toHaveBeenCalled();
    menu.vm.$emit("select", "setting");
    expect(mocks.populate).toHaveBeenCalledTimes(1);
  });
});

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
    campaign.canGenerate = false;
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
