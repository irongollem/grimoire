import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useAskPrefillStore } from "@/stores/ui/askPrefill";
import QuestFlowStarter from "./QuestFlowStarter.vue";
import { QUEST_SUMMARY_MAX } from "@/lib/quests/summary";

// QuestDesignerPanel (#873) pulls in a wide composable surface of its own
// (subscription, credits, provider config, npc/location/faction pools, the
// designer composable itself) that this file has no reason to exercise —
// QuestDesignerPanel.test.ts already covers its behaviour. Stubbing it here
// keeps this file testing only what QuestFlowStarter itself is responsible
// for: which panel renders for which mode.
vi.mock("@/components/quests/flow/QuestDesignerPanel.vue", () => ({
  default: { name: "QuestDesignerPanel", props: ["parentId", "initialProse"], template: "<div data-testid=\"designer\">{{ initialProse }}</div>" },
}));

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  createBeat: vi.fn(),
  push: vi.fn(),
  ui: { dmMode: "play" as "prep" | "play" },
  campaign: { canGenerate: true, canSmartSearch: true },
}));

vi.mock("@/composables/quests/useQuests", () => ({
  useCreateQuest: () => ({ mutateAsync: mocks.create }),
}));
vi.mock("@/composables/quests/useQuestFlow", () => ({
  useCreateQuestBeat: () => ({ mutateAsync: mocks.createBeat }),
}));
vi.mock("vue-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("vue-router")>(),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => mocks.ui }));
// Reactive so a test can switch the campaign's AI off while the starter is mounted.
const campaignState = reactive(mocks.campaign);
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaignState }));

describe("QuestFlowStarter", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.create.mockReset();
    mocks.createBeat.mockReset().mockResolvedValue({ id: "beat-new" });
    mocks.push.mockReset();
    mocks.ui.dmMode = "play";
    campaignState.canGenerate = true;
    campaignState.canSmartSearch = true;
  });

  // Bug caught: Ask's "Open quest" landed on the typed form with the description lost, so the DM described it twice.
  it("opens the Designer with the description Ask Grimoire left, and only then", async () => {
    useAskPrefillStore().offer("quest_designer", "A heist in the mint");
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    expect(wrapper.get("[data-testid=designer]").text()).toBe("A heist in the mint");
    wrapper.unmount();

    const plain = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    expect(plain.find("[data-testid=designer]").exists()).toBe(false);
  });

  // Bug caught: with AI off the Designer's mode has no button, so a request switched the page into a mode the DM cannot leave.
  it("ignores the request when the campaign's AI is off", () => {
    campaignState.canGenerate = false;
    useAskPrefillStore().offer("quest_designer", "A heist in the mint");
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    expect(wrapper.find("[data-testid=designer]").exists()).toBe(false);
  });

  it("creates the quest shell and opens its overview", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, {
      props: { parentId: "parent-1" },
      global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } },
    });

    await wrapper.findAll("input")[0]!.setValue("  The Sunken Road  ");
    await wrapper.findAll("input")[1]!.setValue("Follow the bells below the lake.");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      parent_quest_id: "parent-1",
      title: "The Sunken Road",
      summary: "Follow the bells below the lake.",
      status: "undiscovered",
    }));
    expect(mocks.push).toHaveBeenCalledWith({ path: "/quests/quest-new", query: {} });
  });

  // The DB trigger makes the first beat a quest's entry the moment it exists
  // (`private.settle_quest_entry_beat`) — the starter never sets
  // `entry_beat_id` itself, only writes the beat.
  it("writes the rumor beat with the quest, titled The rumor, with no route", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });

    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    // "Rumor" is a visibility, not a kind: the beat is born `rumored`, so the
    // player journal already says a rumour is circulating before any text.
    expect(mocks.createBeat).toHaveBeenCalledWith(expect.objectContaining({
      quest_id: "quest-new",
      campaign_id: "camp-1",
      title: "The rumor",
      kind: "neutral",
      visibility: "rumored",
      canvas_x: 0,
      canvas_y: 0,
    }));
    expect(mocks.push).toHaveBeenCalledWith({ path: "/quests/quest-new", query: {} });
  });

  it("keeps the failure in context when the rumor beat cannot be created, and never navigates away", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    mocks.createBeat.mockRejectedValue(new Error("Beat insert failed"));
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });

    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain("Beat insert failed");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  // Regression guard for #799: `quests.rewards` and the currency/item reward
  // columns are gone from the schema, so sending them in the insert fails at
  // the database. This asserts the client-side row shape, not just that the
  // call happened.
  it("never sends the deleted reward columns on the created quest", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });

    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    const insert = mocks.create.mock.calls[0]![0] as Record<string, unknown>;
    for (const column of [
      "rewards", "reward_pp", "reward_gp", "reward_ep", "reward_sp", "reward_cp",
      "reward_item_ids", "reward_currency_pools",
    ]) {
      expect(insert).not.toHaveProperty(column);
    }
  });

  // The database enforces this too (`quests_summary_is_one_line`, migration
  // 20260906160921) — this is the fast, friendly version of the same rule.
  it("caps the premise input at QUEST_SUMMARY_MAX and names the player audience in its placeholder", () => {
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    const summaryInput = wrapper.findAll("input")[1]!;
    expect(summaryInput.attributes("maxlength")).toBe(String(QUEST_SUMMARY_MAX));
    expect(summaryInput.attributes("placeholder")).toContain("Players see this");
  });

  // The regression this guards: creating a flow used to write `dmMode = "prep"`,
  // so a DM improvising a quest mid-session silently stopped broadcasting and the
  // next NPC reveal went out unannounced. The overview is now named in the URL,
  // so the landing surface no longer costs the session. See #758.
  it("leaves a running session alone", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, {
      global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } },
    });

    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    expect(mocks.ui.dmMode).toBe("play");
  });

  it("keeps creation failures in context", async () => {
    mocks.create.mockRejectedValue(new Error("Quest insert failed"));
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    await wrapper.findAll("input")[0]!.setValue("Broken road");
    await wrapper.get('button[aria-label="Create quest"]').trigger("click");
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain("Quest insert failed");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  // #873 — the third mode, forwarding parentId the same way the paste mode does.
  it("renders the quest designer panel in Design it mode", async () => {
    const wrapper = mount(QuestFlowStarter, {
      props: { parentId: "parent-1" },
      global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } },
    });

    await wrapper.get('button[aria-label="Design it"]').trigger("click");

    const designer = wrapper.findComponent({ name: "QuestDesignerPanel" });
    expect(designer.exists()).toBe(true);
    expect(designer.props("parentId")).toBe("parent-1");
  });

  // Bugs (#1449): smart search losing "Paste a page" (extraction), or gaining "Design it" (writing).
  it.each([
    { name: "everything", canSmartSearch: true, canGenerate: true, paste: true, design: true },
    { name: "smart search only", canSmartSearch: true, canGenerate: false, paste: true, design: false },
    { name: "no AI", canSmartSearch: false, canGenerate: false, paste: false, design: false },
  ])("with $name, offers paste $paste and design $design", ({ canSmartSearch, canGenerate, paste, design }) => {
    campaignState.canSmartSearch = canSmartSearch;
    campaignState.canGenerate = canGenerate;
    const wrapper = mount(QuestFlowStarter, { global: { stubs: { RouterLink: RouterLinkStub, PaywallModal: true } } });
    expect(wrapper.text()).toContain("Type it");
    expect(wrapper.text().includes("Paste a page")).toBe(paste);
    expect(wrapper.text().includes("Design it")).toBe(design);
  });

  const stubs = { RouterLink: RouterLinkStub, PaywallModal: true };
  const enter = (w: ReturnType<typeof mount>) => w.findAll("input")[0]!.trigger("keydown.enter");

  it("pressing Enter on a blank title creates nothing", async () => {
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("   ");
    await enter(wrapper);
    await flushPromises();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a second Enter while the first is still saving does not create a second quest", async () => {
    let finish: (v: { id: string; campaign_id: string }) => void = () => {};
    mocks.create.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await enter(wrapper);
    await enter(wrapper);
    finish({ id: "quest-new", campaign_id: "camp-1" });
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("sends no summary at all rather than an empty one", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await wrapper.findAll("input")[1]!.setValue("   ");
    await enter(wrapper);
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ summary: null }));
  });

  it("a quest refused for quota opens the paywall, with no error line and no beat written", async () => {
    mocks.create.mockRejectedValue({ message: "quota_exceeded" });
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await enter(wrapper);
    await flushPromises();
    expect(wrapper.findComponent({ name: "PaywallModal" }).props("modelValue")).toBe(true);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(mocks.createBeat).not.toHaveBeenCalled();
  });

  it("after a failure the DM can retry, and the old error goes when the retry starts", async () => {
    mocks.create.mockRejectedValueOnce(new Error("Quest insert failed")).mockResolvedValue({ id: "quest-new", campaign_id: "camp-1" });
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await enter(wrapper);
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain("Quest insert failed");
    await enter(wrapper);
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(mocks.push).toHaveBeenCalled();
  });

  it("refuses loudly when the created quest belongs to no campaign, and writes no beat", async () => {
    mocks.create.mockResolvedValue({ id: "quest-new", campaign_id: null });
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.findAll("input")[0]!.setValue("The Sunken Road");
    await enter(wrapper);
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain("outside any campaign");
    expect(mocks.createBeat).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("switching the campaign's AI off while in Design it mode drops back to Type it", async () => {
    const wrapper = mount(QuestFlowStarter, { global: { stubs } });
    await wrapper.get('button[aria-label="Design it"]').trigger("click");
    expect(wrapper.findComponent({ name: "QuestDesignerPanel" }).exists()).toBe(true);
    campaignState.canGenerate = false;
    await flushPromises();
    expect(wrapper.findComponent({ name: "QuestDesignerPanel" }).exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Create quest"]').exists()).toBe(true);
  });
});
