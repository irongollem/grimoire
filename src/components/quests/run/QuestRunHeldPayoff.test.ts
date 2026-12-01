import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import QuestRunHeldPayoff from "./QuestRunHeldPayoff.vue";
import type { LootPlacement, QuestHeldPayoff } from "@/types/quest.types";

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), fire: vi.fn(), answer: vi.fn() }));
vi.mock("@/composables/quests/useLootBatchChoice", () => ({ useLootBatchChoice: () => ({ answerFor: mocks.answer }) }));

vi.mock("@/composables/quests/useQuestFlow", () => ({
  useDispatchLoot: () => ({ mutateAsync: mocks.dispatch }),
}));
vi.mock("@/composables/quests/useQuestThreads", () => ({
  useFireHeldConsequence: () => ({ mutateAsync: mocks.fire }),
}));

vi.mock("@/composables/quests/useQuestClocks", () => ({
  useQuestClocks: () => ({ data: { value: [{ id: "clock-1", label: "The count", segments: 6 }] } }),
}));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({ data: { value: [{ id: "npc-1", name: "Scrim" }] } }),
}));
vi.mock("@/composables/factions/useFactions", () => ({
  useAllFactions: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocationTree: () => ({ locationOptions: { value: [{ id: "loc-roost", name: "The Roost", depth: 0 }] } }),
}));

const currencyLoot: LootPlacement = {
  id: "loot-1", beat_id: "beat-1", quest_id: "quest-1", location_id: null, campaign_id: "c1",
  kind: "currency", item_id: null, library_item_id: null, base_library_item_id: null, quantity: 1, label: "80 gp, skimmed", payload: {},
  source_type: "prepared", source_id: null, sort_order: 0, dispatch_message_id: null, dispatched_at: null,
  delivery_state: "held", quantity_remaining: 1, claimed_by_names: [], handed_out_this_session: false, created_by: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};

const heldEvent: QuestHeldPayoff = {
  event_id: "ev-1", consequence_id: "cq-1", action: "shift_npc_relationship", target_objective_id: null,
  target_npc_id: "npc-1", target_quest_id: null, target_document_id: null, target_clock_id: null, target_location_id: null, target_faction_id: null, action_payload: {}, after_days: 0,
  held_at: "2026-01-01T00:00:00Z", beat_id: "beat-1", beat_title: "Confront Ser Vallis",
};

describe("QuestRunHeldPayoff", () => {
  beforeEach(() => {
    mocks.dispatch.mockReset();
    mocks.fire.mockReset();
    mocks.answer.mockReset();
    mocks.answer.mockResolvedValue({ cancelled: false });
  });

  it("says nothing is held back rather than hiding the panel", () => {
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [], held: [] } });
    expect(wrapper.text()).toContain("Nothing held back");
  });

  it("counts loot and held events together", () => {
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [currencyLoot], held: [heldEvent] } });
    expect(wrapper.text()).toContain("2 to dispatch");
    expect(wrapper.text()).toContain("currency · prepared");
  });

  it("dispatches one loot entry through the sole writer", async () => {
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [currencyLoot], held: [] } });
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(mocks.dispatch).toHaveBeenCalledWith({ entryIds: ["loot-1"], campaignId: "c1", choice: undefined });
  });

  it("sends the DM's Give choice with the dispatch, asked about that entry only (fails if the choice is dropped)", async () => {
    const choice = { mode: "give", partyMemberId: "pm-1" };
    mocks.answer.mockResolvedValue({ cancelled: false, choice });
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [currencyLoot], held: [] } });
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(mocks.answer).toHaveBeenCalledWith([currencyLoot]);
    expect(mocks.dispatch).toHaveBeenCalledWith({ entryIds: ["loot-1"], campaignId: "c1", choice });
  });

  it("cancelling the question dispatches nothing and shows no error (fails if a cancelled ask still posts)", async () => {
    mocks.answer.mockResolvedValue({ cancelled: true });
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [currencyLoot], held: [] } });
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain("Could not");
  });

  it("fires a held consequence from the log", async () => {
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [], held: [heldEvent] } });
    expect(wrapper.text()).toContain("Shifts an NPC's disposition");
    await wrapper.find("button").trigger("click");
    expect(mocks.fire).toHaveBeenCalledWith({ eventId: "ev-1" });
  });

  it("names the target and the delay of a held #1011 verb", () => {
    const moved: QuestHeldPayoff = { ...heldEvent, event_id: "ev-2", action: "move_npc", target_npc_id: "npc-1", target_location_id: "loc-roost", after_days: 3 };
    const ticked: QuestHeldPayoff = { ...heldEvent, event_id: "ev-3", action: "tick_clock", target_clock_id: "clock-1", action_payload: { step: 2 } };
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", questId: "quest-1", loot: [], held: [moved, ticked] } });
    expect(wrapper.text()).toContain("Scrim moves to The Roost");
    expect(wrapper.text()).toContain("in 3 days");
    expect(wrapper.text()).toContain("The count ticks 2");
  });

  // #1164: fifteen rows pushed What happens next a screen down.
  it("folds a long list to four rows and opens the rest on Show all", async () => {
    const loot = Array.from({ length: 5 }, (_, i) => ({ ...currencyLoot, id: `loot-${i}`, label: `Purse ${i}` }));
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot, held: [heldEvent] } });
    const rows = () => wrapper.findAllComponents({ name: "AppButton" }).filter((b) => ["Dispatch", "Fire now"].includes(b.props("label"))).length;
    expect(rows()).toBe(4);
    expect(wrapper.text()).toContain("6 to dispatch");
    expect(wrapper.text()).not.toContain("Shifts an NPC's disposition");
    await wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === "Show all 6")!.trigger("click");
    expect(rows()).toBe(6);
    expect(wrapper.text()).toContain("Shifts an NPC's disposition");
  });

  it("shows every row with no Show all when four or fewer wait", () => {
    const loot = Array.from({ length: 3 }, (_, i) => ({ ...currencyLoot, id: `loot-${i}` }));
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot, held: [heldEvent] } });
    expect(wrapper.findAllComponents({ name: "AppButton" }).map((b) => b.props("label"))).toEqual(["Dispatch", "Dispatch", "Dispatch", "Fire now"]);
  });

  const button = (w: ReturnType<typeof mount>, label: string) => w.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label)!;

  it("says where a held event was held; a ledger verb ignores its stored delay, a world verb states it", () => {
    const ledger: QuestHeldPayoff = { ...heldEvent, event_id: "ev-a", action: "complete", target_objective_id: "obj-1", after_days: 5 };
    const world: QuestHeldPayoff = { ...heldEvent, event_id: "ev-b", action: "grant_knowledge", action_payload: { text: "x" }, after_days: 5, beat_title: null };
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [], held: [ledger, world] } });
    const captions = wrapper.findAll("p.text-caption.text-muted-foreground").map((p) => p.text());
    expect(captions).toContain("held at Confront Ser Vallis");
    expect(captions.some((c) => c.startsWith("held ·") && c.includes("5 days"))).toBe(true);
  });

  it("a refused dispatch or fire says why, releases the button, and a retry clears the message", async () => {
    mocks.dispatch.mockRejectedValueOnce("refused").mockResolvedValue(undefined);
    mocks.fire.mockRejectedValueOnce("refused").mockResolvedValue(undefined);
    const wrapper = mount(QuestRunHeldPayoff, { props: { campaignId: "c1", loot: [currencyLoot], held: [heldEvent] } });
    await button(wrapper, "Dispatch").trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toBe("Could not drop loot in chat");
    expect(button(wrapper, "Dispatch").props("loading")).toBe(false);
    await button(wrapper, "Fire now").trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toBe("Could not fire the held consequence");
    expect(button(wrapper, "Fire now").props("loading")).toBe(false);
    await button(wrapper, "Fire now").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});
