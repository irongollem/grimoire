// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import type { PendingEvent, RunCombatant } from "@/types/encounter.types";

const h = vi.hoisted(() => ({ dispatch: vi.fn(), rollConditionSave: vi.fn(), rollOwn: vi.fn() }));
const store = reactive({ pendingEvents: [] as PendingEvent[], combatants: [] as RunCombatant[], dispatch: h.dispatch });

vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => store }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({
    data: ref([
      { id: "pm-played", is_dm_managed: false, owner_user_id: "u1" },
      { id: "pm-npc", is_dm_managed: true, owner_user_id: null },
    ]),
  }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/encounters/useEventSaves", () => ({ useOwnSaveRoll: () => h.rollOwn }));
vi.mock("@/composables/encounters/useActionResolution", () => ({
  useActionResolution: () => ({
    // A stat block for monsters only.
    saveBonusFor: (c: RunCombatant) => (c.type === "monster" ? 2 : null),
    rollConditionSave: h.rollConditionSave,
  }),
}));

import RunnerPendingEvents from "./RunnerPendingEvents.vue";

const creature = (id: string, name: string, type: "monster" | "player", member?: string): RunCombatant => ({
  instance_id: id, type, name, faction_id: "f", initiative: 10, hp: 10, max_hp: 10, ac: "12", conditions: [], curses: [],
  death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...(member === undefined ? {} : { party_member_id: member }),
});

const pending = (over: Partial<PendingEvent> = {}): PendingEvent => ({
  id: "p1", event_id: "e1", label: "Cave-in", shown: true, instance_ids: ["g1", "g2", "h1"],
  save: null, effects: [{ kind: "condition", name: "Prone" }] as PendingEvent["effects"], asked: false, results: {}, ...over,
});

beforeEach(() => {
  h.dispatch.mockClear();
  h.rollConditionSave.mockReset();
  h.rollOwn.mockReset();
  store.combatants = [creature("g1", "Goblin A", "monster"), creature("g2", "Goblin B", "monster"), creature("h1", "Hero", "player", "pm-played")];
  store.pendingEvents = [pending()];
});

const button = (w: ReturnType<typeof mount>, label: string) => w.findAll("button").find((b) => b.text().includes(label));

describe("RunnerPendingEvents", () => {
  it("shows nothing while no event waits", () => {
    store.pendingEvents = [];
    expect(mount(RunnerPendingEvents).find("[data-testid=pending-events]").exists()).toBe(false);
  });

  // Bug caught: one malformed rule from an imported event threw while the card was drawn, and the DM had no way past it.
  it("leaves out a rule it cannot read and keeps the rest", () => {
    store.pendingEvents = [pending({ effects: [{ kind: "prompt_save", on_fail: "1d6" }, { kind: "condition", name: "Prone" }] as unknown as PendingEvent["effects"] })];
    const w = mount(RunnerPendingEvents);
    expect(w.get("[data-testid=pending-what]").text()).toContain("Prone");
    expect(button(w, "Skip")).toBeDefined();
  });

  // Bug caught: Apply sent every creature in the event, ignoring the ones the DM unticked.
  it("without a save, Apply sends only the creatures left ticked", async () => {
    const w = mount(RunnerPendingEvents);
    await w.findAll("input[type=checkbox]")[1].setValue(false);
    await button(w, "Apply")!.trigger("click");
    expect(h.dispatch).toHaveBeenCalledWith({ type: "apply_event", id: "p1", instanceIds: ["g1", "h1"] });
  });

  it("Skip drops the event without applying it", async () => {
    const w = mount(RunnerPendingEvents);
    await button(w, "Skip")!.trigger("click");
    expect(h.dispatch).toHaveBeenCalledWith({ type: "skip_event", id: "p1" });
  });

  // Bug caught: asking for the saves asked everyone, including the creature the DM had left out.
  it("Ask for saves narrows to the ticked creatures", async () => {
    store.pendingEvents = [pending({ save: { ability: "dex", dc: 13 } })];
    const w = mount(RunnerPendingEvents);
    await w.findAll("input[type=checkbox]")[0].setValue(false);
    await button(w, "Ask for saves")!.trigger("click");
    expect(h.dispatch).toHaveBeenCalledWith({ type: "ask_event_saves", id: "p1", instanceIds: ["g2", "h1"] });
  });

  describe("after the saves were asked for", () => {
    const asked = (results: PendingEvent["results"]) => {
      store.pendingEvents = [pending({ save: { ability: "dex", dc: 13 }, asked: true, results })];
    };

    // Bug caught: Apply sent every creature, so someone who passed took the rules too.
    it("Apply sends exactly the creatures that failed", async () => {
      asked({ g1: { total: 9, passed: false }, g2: { total: 15, passed: true } });
      const w = mount(RunnerPendingEvents);
      const apply = button(w, "Apply to 1 who failed")!;
      await apply.trigger("click");
      expect(h.dispatch).toHaveBeenCalledWith({ type: "apply_event", id: "p1", instanceIds: ["g1"] });
    });

    // Bug caught: a creature nobody had rolled for counted as failed and took the rules.
    it("leaves out creatures with no result, and says so", () => {
      asked({ g1: { total: 9, passed: false } });
      const w = mount(RunnerPendingEvents);
      expect(w.find("[data-testid=pending-undecided]").text()).toContain("2 without a result");
    });

    // Bug caught: a roll that arrived from a player's own device never showed, so the DM kept waiting.
    it("shows a player's total as it arrives, and waits for one that has not", () => {
      asked({ h1: { total: 8, passed: false } });
      const rows = mount(RunnerPendingEvents).findAll("[data-testid=pending-row]");
      expect(rows[2].text()).toContain("8: Failed");
      store.pendingEvents = [pending({ save: { ability: "dex", dc: 13 }, asked: true, results: {} })];
      const waiting = mount(RunnerPendingEvents).findAll("[data-testid=pending-row]");
      expect(waiting[2].text()).toContain("waiting for Hero");
    });

    // Bug caught: a player at the table with no device could never be settled, so the event hung.
    it("lets the DM settle a played character by hand, with no total", async () => {
      asked({});
      const w = mount(RunnerPendingEvents);
      const row = w.findAll("[data-testid=pending-row]")[2];
      expect(row.text()).not.toContain("Roll");
      await row.findAll("button").find((b) => b.text() === "Failed")!.trigger("click");
      expect(h.dispatch).toHaveBeenCalledWith({ type: "set_event_result", id: "p1", instanceId: "h1", total: null, passed: false });
    });

    // Bug caught: the DM's monster roll never reached the fight, or was judged against the wrong DC.
    it("rolls for a monster against the event's DC and records the total", async () => {
      asked({});
      h.rollConditionSave.mockResolvedValue({ total: 11, success: false });
      const w = mount(RunnerPendingEvents);
      await w.findAll("[data-testid=pending-row]")[0].findAll("button").find((b) => b.text() === "Roll")!.trigger("click");
      await vi.waitFor(() => expect(h.dispatch).toHaveBeenCalled());
      expect(h.rollConditionSave).toHaveBeenCalledWith(expect.objectContaining({ ability: "dex", dc: 13 }));
      expect(h.dispatch).toHaveBeenCalledWith({ type: "set_event_result", id: "p1", instanceId: "g1", total: 11, passed: false });
    });

    // Bug caught: a character nobody plays showed "waiting for" forever, since no device would ever answer.
    it("counts a character nobody plays as the DM's to roll", async () => {
      store.combatants = [creature("n1", "Sidekick", "player", "pm-npc")];
      store.pendingEvents = [pending({ instance_ids: ["n1"], save: { ability: "dex", dc: 13 }, asked: true })];
      h.rollOwn.mockResolvedValue(14);
      const w = mount(RunnerPendingEvents);
      expect(w.find("[data-testid=pending-state]").text()).toBe("not rolled");
      await w.findAll("button").find((b) => b.text() === "Roll")!.trigger("click");
      await vi.waitFor(() => expect(h.dispatch).toHaveBeenCalled());
      expect(h.dispatch).toHaveBeenCalledWith({ type: "set_event_result", id: "p1", instanceId: "n1", total: 14, passed: true });
      // Bug caught: the roll ignored what another event already does to the character, which only its combatant says.
      expect(h.rollOwn.mock.calls[0]?.[2]).toMatchObject({ instance_id: "n1" });
    });
  });
});
