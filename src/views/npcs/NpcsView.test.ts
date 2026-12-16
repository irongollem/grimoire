// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const open = vi.fn();
const mobile = ref(false);
const campaign = { canGenerate: true, activeCampaign: { calendar_id: "" } };
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useRoute: () => ({ query: {} }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/composables/locations/useLocations", () => ({ useLocationTree: () => ({ locationOptions: ref([]), getDescendantIds: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: ref([]) }),
  usePopulateSettingNpcs: () => ({ isPending: ref(false), mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn(), gateQuotaError: vi.fn() }),
}));
vi.mock("@/composables/useDetailModal", () => ({ useDetailModal: () => ({ showList: ref(true) }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsMobile: () => mobile }));
vi.mock("@/composables/useBarCreate", () => ({ useBarCreate: vi.fn() }));
vi.mock("@/composables/useListLayout", () => ({ useListLayout: () => ref("grid") }));

import NpcsView from "./NpcsView.vue";

const click = { emits: ["click"], template: '<button @click="$emit(\'click\')" />' };
const stubs = {
  ListActionButton: click,
  AppButton: click,
  ListPageLayout: { template: "<div><slot name='actions' /></div>" },
  MobileSheet: { template: "<div><slot /></div>" },
};
const mountView = () => shallowMount(NpcsView, { global: { stubs } });
const mountPhone = () => { mobile.value = true; return mountView(); };

describe("NpcsView Generate / Roll", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    open.mockClear();
    campaign.canGenerate = true;
    mobile.value = false;
  });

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
