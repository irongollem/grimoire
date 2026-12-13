// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerTurnBar from "./RunnerTurnBar.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";

const beastArt = vi.hoisted(() => ({ byId: new Map<string, { image_url: string | null }>() }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: { value: beastArt.byId } }),
}));


function combatant(id: string, initiative: number | null): RunCombatant {
  return {
    instance_id: id, type: "monster", name: `Name ${id}`, faction_id: "f", initiative, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

const stubs = { FocalImage: true };
const mountBar = () => mount(RunnerTurnBar, { global: { stubs } });
const button = (w: ReturnType<typeof mount>, text: string) =>
  w.findAll("button").find((b) => b.text().includes(text));

describe("RunnerTurnBar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("in combat the centre opens the active combatant and shows where the round stands", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18), combatant("b", 12)];
    store.round = 2;
    store.activeIndex = 1;
    const w = mountBar();
    const centre = w.find("[aria-label='Open the active combatant']");
    expect(centre.text()).toContain("Name b");
    expect(centre.text()).toContain("Round 2 · 2 of 2");
    await centre.trigger("click");
    expect(w.emitted("open-active")).toHaveLength(1);
  });

  // Bug: Previous turn was live on the first turn of the fight and did nothing.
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

  it("Next and Previous emit their own events, not each other's", async () => {
    const store = useEncounterRunStore();
    store.combatants = [combatant("a", 18)];
    store.round = 2;
    const w = mountBar();
    await button(w, "Next")!.trigger("click");
    await w.find("[aria-label='Previous turn']").trigger("click");
    expect(w.emitted("next")).toHaveLength(1);
    expect(w.emitted("prev")).toHaveLength(1);
  });
});
