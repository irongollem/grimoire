// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

const npc = (id: string, location_id: string | null) => ({
  id, name: id, disguise_name: null, race: null, occupation: null, tags: [], location_id,
  status: "alive", relationship: "friendly",
});

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  campaign: { canGenerate: true, activeCampaign: { calendar_id: "" } as { calendar_id: string } | null },
  mobile: { value: false },
  npcs: [] as unknown[],
}));
const open = mocks.open;
const campaign = mocks.campaign;

vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// Read at mount: a test sets `mocks.mobile` before it mounts.
vi.mock("@/composables/useBreakpoint", async (original) => {
  const { ref: vueRef } = await import("vue");
  return { ...(await original<typeof import("@/composables/useBreakpoint")>()), useIsMobile: () => vueRef(mocks.mobile.value) };
});
vi.mock("@/composables/useBarCreate", () => ({ useBarCreate: vi.fn() }));
vi.mock("@/composables/useDetailModal", () => ({ useDetailModal: () => ({ showList: ref(true) }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: mocks.open }) }));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn(), gateQuotaError: () => false }),
}));
vi.mock("@/composables/npcs/useNpcListLayout", () => ({ useNpcListLayout: () => ref("rows") }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: ref(mocks.npcs), isLoading: ref(false) }),
  usePopulateSettingNpcs: () => ({ isPending: ref(false), mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref([{ id: "town", name: "Brightwater" }]) }),
  useLocationTree: () => ({ locationOptions: ref([]), getDescendantIds: () => new Set<string>() }),
}));
vi.mock("@/composables/connections/useConnections", () => ({ useCampaignLinkEnds: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));

import NpcsView from "./NpcsView.vue";
import { useNpcsUiStore } from "@/stores/ui/npcs";

beforeEach(() => {
  setActivePinia(createPinia());
  open.mockClear();
  campaign.canGenerate = true;
  campaign.activeCampaign = { calendar_id: "" };
  mocks.mobile.value = false;
  mocks.npcs = [];
});

const click = { emits: ["click"], template: '<button @click="$emit(\'click\')" />' };
const stubs = {
  ListActionButton: click,
  AppButton: click,
  ListPageLayout: { template: "<div><slot name='actions' /></div>" },
  MobileSheet: { template: "<div><slot /></div>" },
};
const mountView = () => shallowMount(NpcsView, { global: { stubs } });
const mountPhone = () => { mocks.mobile.value = true; return mountView(); };

describe("NpcsView Generate / Roll", () => {
  // Bug caught: Roll shown at Everything beside Generate, or Generate (AI) shown below it.
  it("shows Generate at Everything and Roll below, in the toolbar", () => {
    const on = mountView();
    expect(on.html()).toContain('label="Generate"');
    expect(on.find('[data-testid="npc-roll"]').exists()).toBe(false);
    campaign.canGenerate = false;
    const off = mountView();
    expect(off.html()).not.toContain('label="Generate"');
    expect(off.find('[data-testid="npc-roll"]').exists()).toBe(true);
  });

  // Bug caught: the phone overflow menu still showing nothing (or Generate) below Everything.
  it("shows Generate at Everything and Roll below, in the phone menu", () => {
    expect(mountPhone().find('[data-testid="npc-roll-menu"]').exists()).toBe(false);
    campaign.canGenerate = false;
    const off = mountPhone();
    expect(off.html()).not.toContain('label="Generate"');
    expect(off.find('[data-testid="npc-roll-menu"]').exists()).toBe(true);
  });

  // Bug caught: Roll wired to nothing, or to a different card than the NPC one.
  it("both Roll buttons open the NPC card", async () => {
    campaign.canGenerate = false;
    await mountView().get('[data-testid="npc-roll"]').trigger("click");
    expect(open).toHaveBeenLastCalledWith("npc");
    open.mockClear();
    await mountPhone().get('[data-testid="npc-roll-menu"]').trigger("click");
    expect(open).toHaveBeenCalledWith("npc");
  });
});

describe("NpcsView phone filter sheet (#1437)", () => {
  // Bug: the button counts by its own rules and promises fewer NPCs than the list then shows.
  it("counts on Show N what the list would keep, a search by place included", () => {
    campaign.canGenerate = false;
    campaign.activeCampaign = null;
    mocks.mobile.value = true;
    mocks.npcs = [npc("Aldric", "town"), npc("Bryn", null)];
    useNpcsUiStore().npcsSearchQuery = "brightwater";
    const wrapper = shallowMount(NpcsView, {
      global: { stubs: { MobileSheet: { template: '<div><slot /><slot name="footer" /></div>' } } },
    });
    expect(wrapper.findAll("button").map((b) => b.text())).toContain("Show 1");
  });
});
