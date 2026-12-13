// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import PlayInitiativeList from "./PlayInitiativeList.vue";

function c(id: string, initiative: number): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative, hp: 5, max_hp: 5, ac: "10",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: null,
  };
}

function setup(started: boolean) {
  const store = useEncounterRunStore();
  store.combatants = [c("a", 20), c("b", 10), c("c", 5)];
  store.started = started;
  store.round = 1;
  store.activeIndex = 1;
  return mount(PlayInitiativeList, { props: { selectedId: null }, global: { stubs: { PlayPortrait: true } } });
}

describe("PlayInitiativeList", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // #1437: a 4px bar alone left the DM hunting for whose turn it was.
  it("puts the Now pill on exactly the active row", () => {
    const w = setup(true);
    const pills = w.findAll("[data-testid=initiative-now]");
    expect(pills).toHaveLength(1);
    expect(w.get("[data-turn=true]").text()).toContain("Now");
    expect(w.get("[data-turn=true]").text()).toContain("b");
  });

  it("marks nobody before the fight starts", () => {
    const w = setup(false);
    expect(w.find("[data-testid=initiative-now]").exists()).toBe(false);
    expect(w.find("[data-turn=true]").exists()).toBe(false);
  });
});
