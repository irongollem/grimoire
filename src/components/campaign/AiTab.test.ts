// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  campaign: { activeCampaignId: "c1", activeCampaign: { id: "c1", ai_level: "search" as string | null }, switchToCampaign: vi.fn() },
  update: vi.fn(),
  acknowledged: false,
  isPro: true,
  acknowledge: vi.fn(),
}));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useUpdateCampaign: () => ({ mutateAsync: mocks.update }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: ref(mocks.isPro) }) }));
vi.mock("@/composables/account/useChildAccount", () => ({ useChildAccount: () => ({ isChild: ref(false) }) }));
vi.mock("@/composables/ai/useProviderConfig", () => ({
  useProviderConfig: () => ({ query: { data: ref(undefined) }, rowFor: () => undefined, imageMultiplierFor: () => 1 }),
}));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: () => 1 }) }));
vi.mock("@/composables/ai/useAiAcknowledgements", () => ({
  useAiAcknowledgements: () => ({ hasAcknowledged: () => mocks.acknowledged, acknowledge: mocks.acknowledge }),
}));

import AiTab from "./AiTab.vue";

const stubs = {
  RouterLink: { template: "<a><slot /></a>" },
  AiUsageStatsPanel: { template: "<p>usage-panel</p>" },
  ProFeatureGate: { template: "<p>pro-gate</p>" },
  AiNoticeDialog: {
    props: ["modelValue"],
    emits: ["cancel"],
    template: "<button v-if='modelValue' class='notice-cancel' type='button' @click=\"$emit('cancel')\">notice</button>",
  },
};
const render = () => mount(AiTab, { global: { stubs } });
const slide = (wrapper: ReturnType<typeof render>, position: number) => wrapper.get('input[type="range"]').setValue(position);
const save = async (wrapper: ReturnType<typeof render>) => {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  return mocks.update.mock.calls.at(-1)?.[0].update;
};

beforeEach(() => {
  mocks.campaign.activeCampaign = { id: "c1", ai_level: "search" };
  mocks.update.mockReset().mockResolvedValue(mocks.campaign.activeCampaign);
  mocks.acknowledged = false;
  mocks.isPro = true;
  mocks.acknowledge.mockReset();
});

describe("AI settings: the three stops (#1449)", () => {
  // Bug: an unchosen campaign drawn as if it had no AI, or as if it had everything.
  it("shows an unchosen campaign as smart search, which is what it behaves as", () => {
    mocks.campaign.activeCampaign = { id: "c1", ai_level: null };
    expect(render().text()).toContain("Finds things by meaning and checks your imports.");
  });

  // Bug: saving the image setting answers the AI question for an owner who was never asked, so the chooser never comes.
  it.each([
    ["the slider was not touched", false],
    ["the notice for Everything was cancelled", true],
  ])("leaves an unchosen campaign unchosen when %s", async (_why, tried) => {
    mocks.campaign.activeCampaign = { id: "c1", ai_level: null };
    const wrapper = render();
    if (tried) {
      await slide(wrapper, 2);
      await wrapper.get(".notice-cancel").trigger("click");
    }
    const update = await save(wrapper);
    expect(update).not.toHaveProperty("ai_level");
    expect(mocks.acknowledge).not.toHaveBeenCalled();
  });

  it("records the stop an unchosen campaign's owner moves to", async () => {
    mocks.campaign.activeCampaign = { id: "c1", ai_level: null };
    const wrapper = render();
    await slide(wrapper, 0);
    expect((await save(wrapper)).ai_level).toBe("none");
  });

  it("saves the stop chosen", async () => {
    const wrapper = render();
    await slide(wrapper, 0);
    const update = await save(wrapper);
    expect(update.ai_level).toBe("none");
    // Saving here answers a pending second ask, so it must not reappear.
    expect(update.ai_level_reask).toBe(false);
  });

  // Bug: everything allowed, and saved, without the Art 50 notice ever being answered.
  it("asks the notice before allowing everything, and puts the slider back when it is cancelled", async () => {
    const wrapper = render();
    await slide(wrapper, 2);
    await wrapper.get(".notice-cancel").trigger("click");
    expect((await save(wrapper)).ai_level).toBe("search");
  });

  it("does not ask an account that already answered it", async () => {
    mocks.acknowledged = true;
    const wrapper = render();
    await slide(wrapper, 2);
    expect(wrapper.find(".notice-cancel").exists()).toBe(false);
  });

  // Bugs: image and credit settings offered where nothing is generated; the promotion consent, which is about
  // pictures already made, vanishing with them.
  it("shows images and usage only at everything, and the promotion consent always", async () => {
    mocks.acknowledged = true;
    const wrapper = render();
    expect(wrapper.text()).not.toContain("usage-panel");
    expect(wrapper.text()).toContain("Chronicler Promotion");
    await slide(wrapper, 2);
    expect(wrapper.text()).toContain("usage-panel");
    expect(wrapper.text()).toContain("Images");
  });
});
