// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RunnerSaveFlow from "./RunnerSaveFlow.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { SaveStructure, StatBlockEntry } from "@/types/statBlock.types";

function creature(id: string): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "enemy", initiative: 10, hp: 30, max_hp: 30, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
  };
}

const save: SaveStructure = { ability: "con", dc: 12, fail: [], success: "none" } as unknown as SaveStructure;
const entry = { name: "Gaze", description: "", structured: { kind: "save", source: "manual", save } } as unknown as StatBlockEntry;

function mountFlow(silent: boolean) {
  const store = useEncounterRunStore();
  store.combatants = [creature("a"), creature("b")];
  const resolution = { saveBonusFor: () => 2, resolveSaves: vi.fn().mockResolvedValue([{ target: store.combatants[1], success: true }]) };
  const wrapper = mount(RunnerSaveFlow, {
    props: { attacker: store.combatants[0], entry, save, resolution: resolution as never, silent, target: store.combatants[1] },
    global: { stubs: { RunnerResolveTargets: true, RunnerSaveOutcome: true, RunnerDamageAmounts: true, RunnerAppliedLine: true } },
  });
  return wrapper;
}

describe("RunnerSaveFlow: the hidden mark", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: the mark read live from the switch, so turning it back after a hidden save wiped it.
  it("tags saves rolled hidden and keeps the tag when the switch is turned back", async () => {
    const w = mountFlow(true);
    await w.get("[data-testid='roll-saves']").trigger("click");
    await vi.waitFor(() => expect(w.find("[data-testid='hidden-tag']").exists()).toBe(true));
    await w.setProps({ silent: false });
    expect(w.find("[data-testid='hidden-tag']").exists()).toBe(true);
  });

  it("does not tag saves that were posted, even if the switch is turned on afterwards", async () => {
    const w = mountFlow(false);
    await w.get("[data-testid='roll-saves']").trigger("click");
    await vi.waitFor(() => expect(w.find("[data-testid='apply-save']").exists()).toBe(true));
    await w.setProps({ silent: true });
    expect(w.find("[data-testid='hidden-tag']").exists()).toBe(false);
  });
});
