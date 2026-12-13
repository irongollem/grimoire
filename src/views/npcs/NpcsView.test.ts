// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import NpcsView from "./NpcsView.vue";
import { useNpcsUiStore } from "@/stores/ui/npcs";

const npc = (id: string, location_id: string | null) => ({
  id, name: id, disguise_name: null, race: null, occupation: null, tags: [], location_id,
  status: "alive", relationship: "friendly",
});

vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("@/composables/useBreakpoint", async (original) => ({
  ...(await original<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => ref(true),
}));
vi.mock("@/composables/useBarCreate", () => ({ useBarCreate: () => {} }));
vi.mock("@/composables/useDetailModal", () => ({ useDetailModal: () => ({ showList: ref(true) }) }));
vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: vi.fn() }) }));
vi.mock("@/composables/billing/useCreateGate", () => ({
  useCreateGate: () => ({ showPaywall: ref(false), handleNew: vi.fn(), gateQuotaError: () => false }),
}));
vi.mock("@/composables/npcs/useNpcListLayout", () => ({ useNpcListLayout: () => ref("rows") }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: ref([npc("Aldric", "town"), npc("Bryn", null)]), isLoading: ref(false) }),
  usePopulateSettingNpcs: () => ({ isPending: ref(false), mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: () => ({ data: ref([{ id: "town", name: "Brightwater" }]) }),
  useLocationTree: () => ({ locationOptions: ref([]), getDescendantIds: () => new Set<string>() }),
}));
vi.mock("@/composables/connections/useConnections", () => ({ useCampaignLinkEnds: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ isAiEnabled: false, activeCampaign: null }) }));

beforeEach(() => setActivePinia(createPinia()));

describe("NpcsView phone filter sheet (#1437)", () => {
  // Bug: the button counts by its own rules and promises fewer NPCs than the list then shows.
  it("counts on Show N what the list would keep, a search by place included", () => {
    useNpcsUiStore().npcsSearchQuery = "brightwater";
    const wrapper = shallowMount(NpcsView, {
      global: { stubs: { MobileSheet: { template: '<div><slot /><slot name="footer" /></div>' } } },
    });
    expect(wrapper.findAll("button").map((b) => b.text())).toContain("Show 1");
  });
});
