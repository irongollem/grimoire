// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive, ref } from "vue";
import type { AiLevel } from "@edge-shared/aiLevels.ts";

const mocks = vi.hoisted(() => ({
  campaign: null as unknown as {
    activeCampaignId: string;
    activeCampaign: { id: string; user_id: string; ai_level: AiLevel | null; ai_level_reask: boolean };
    switchToCampaign: (next: never) => void;
  },
  update: vi.fn(),
  acknowledged: new Set<string>(),
  isPro: false,
}));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "owner-1" } }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: ref(mocks.isPro) }) }));
vi.mock("@/composables/account/useTermsGate", () => ({ useTermsGate: () => ({ visible: ref(false), settled: ref(true) }) }));
vi.mock("@/composables/account/useChildAccount", () => ({ useChildAccount: () => ({ isChild: ref(false) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useUpdateCampaign: () => ({ mutateAsync: mocks.update }) }));
vi.mock("@/composables/ai/useAiAcknowledgements", () => ({
  useAiAcknowledgements: () => ({
    acknowledgements: ref([]),
    isLoading: ref(false),
    isError: ref(false),
    hasAcknowledged: (kind: string) => mocks.acknowledged.has(kind),
    acknowledge: async (kind: string) => void mocks.acknowledged.add(kind),
  }),
}));
vi.mock("@/components/campaign/AiNoticeDialog.vue", () => ({
  default: {
    name: "AiNoticeDialog",
    props: ["modelValue", "kind", "reask", "proReoffer"],
    emits: ["update:modelValue", "confirm"],
    template: "<div v-if='modelValue' class='chooser' />",
  },
}));

import AiUseNoticeGate from "./AiUseNoticeGate.vue";

function setUp(over: Partial<typeof mocks.campaign.activeCampaign> = {}) {
  mocks.campaign = reactive({
    activeCampaignId: "c1",
    activeCampaign: { id: "c1", user_id: "owner-1", ai_level: "search" as AiLevel | null, ai_level_reask: true, ...over },
    switchToCampaign(next: never) {
      this.activeCampaign = next;
    },
  });
}
async function render() {
  const wrapper = mount(AiUseNoticeGate);
  await flushPromises();
  return wrapper;
}
const dialog = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.findComponent({ name: "AiNoticeDialog" });
const shown = (wrapper: Awaited<ReturnType<typeof render>>) => wrapper.find(".chooser").exists();

beforeEach(() => {
  mocks.acknowledged.clear();
  mocks.isPro = false;
  mocks.update.mockReset().mockImplementation(async ({ update }) => ({ ...mocks.campaign.activeCampaign, ...update }));
});

describe("AiUseNoticeGate: the second ask (#1449)", () => {
  it("asks the owner of a campaign that was switched off, on the second-ask wording", async () => {
    setUp();
    const wrapper = await render();
    expect(shown(wrapper)).toBe(true);
    expect(dialog(wrapper).props("reask")).toBe(true);
  });

  // Bugs: a co-DM or player shown the owner's question; a campaign that was never switched off asked again.
  it.each([
    ["someone else's campaign", { user_id: "owner-2" }],
    ["a campaign with nothing pending", { ai_level_reask: false }],
  ])("says nothing for %s", async (_name, over) => {
    setUp(over);
    expect(shown(await render())).toBe(false);
  });

  // Bug: the question comes back after it was answered, or straight after as the Pro re-ask.
  it.each([false, true])("is asked once, whatever the plan (Pro: %s)", async (pro) => {
    mocks.isPro = pro;
    setUp();
    const wrapper = await render();
    dialog(wrapper).vm.$emit("update:modelValue", false);
    dialog(wrapper).vm.$emit("confirm", "search");
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledWith({ id: "c1", update: { ai_level: "search", ai_level_reask: false } });
    expect(shown(wrapper)).toBe(false);
  });

  it("does not follow a Pro owner's first choice of smart search with the Pro re-ask", async () => {
    mocks.isPro = true;
    setUp({ ai_level: null, ai_level_reask: false });
    const wrapper = await render();
    dialog(wrapper).vm.$emit("update:modelValue", false);
    dialog(wrapper).vm.$emit("confirm", "search");
    await flushPromises();
    expect(shown(wrapper)).toBe(false);
  });
});
