// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { RunCombatant } from "@/types/encounter.types";
import PlayTurnBar from "./PlayTurnBar.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";

function combatant(id: string, initiative: number | null): RunCombatant {
  return {
    instance_id: id, type: "monster", name: `Name ${id}`, faction_id: "f", initiative, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

const mountBar = () => mount(PlayTurnBar, { global: { stubs: { CombatantPortrait: { name: "CombatantPortrait", template: "<i />" } } } });
const button = (w: ReturnType<typeof mountBar>, text: string) => w.findAll("button").find((b) => b.text().includes(text));

describe("PlayTurnBar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useRunnerAutopilot().value = false;
  });

  it("shows where the round stands and opens the active combatant", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18), combatant("b", 12)];
    store.round = 2;
    store.activeIndex = 1;
    const w = mountBar();
    const centre = w.get("[aria-label='Open the active combatant']");
    expect(centre.text()).toContain("Name b");
    expect(centre.text()).toContain("Round 2 · 2 of 2");
    expect(w.findComponent({ name: "CombatantPortrait" }).exists()).toBe(true);
    await centre.trigger("click");
    expect(w.emitted("open-active")).toHaveLength(1);
  });

  // Bug caught: the word "Next" (the bar's word is "Next turn") and Previous/Next emitting each other's events.
  it("says Next turn, and Next and Previous emit their own events", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18)];
    store.round = 2;
    const w = mountBar();
    await button(w, "Next turn")!.trigger("click");
    await w.get("[aria-label='Previous turn']").trigger("click");
    expect(w.emitted("next")).toHaveLength(1);
    expect(w.emitted("prev")).toHaveLength(1);
  });

  // Bug caught: Previous live on the first turn and doing nothing.
  it("disables Previous on the first turn of the fight and explains why", () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18), combatant("b", 12)];
    store.started = true;
    store.round = 1;
    store.activeIndex = 0;
    const prev = mountBar().get("[aria-label='Previous turn']");
    expect(prev.attributes("disabled")).toBeDefined();
    expect(prev.attributes("title")).toMatch(/first turn/);
    store.activeIndex = 1;
    expect(mountBar().get("[aria-label='Previous turn']").attributes("disabled")).toBeUndefined();
  });

  // Bug caught: Next turn playing monsters' turns on a phone with nothing saying so.
  it("marks Autopilot on only while it is on", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18)];
    const w = mountBar();
    expect(w.find("[data-testid='turn-bar-autopilot-on']").exists()).toBe(false);
    useRunnerAutopilot().value = true;
    await w.vm.$nextTick();
    expect(w.get("[data-testid='turn-bar-autopilot-on']").text()).toBe("Autopilot on");
  });
});
