import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { EncounterEvent, RunCombatant } from "@/types/encounter.types";

const creature = (id: string, over: Partial<RunCombatant> = {}): RunCombatant => ({
  instance_id: id, type: "monster", name: id, faction_id: "enemy", initiative: 10, hp: 10, max_hp: 10, ac: "12", conditions: [], curses: [],
  death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...over,
});

const gas: EncounterEvent = {
  id: "gas", name: "Poison gas", trigger: { type: "manual" }, fire_once: false, is_player_visible: true,
  actions: [{ type: "effect", targets: "everyone", save: { ability: "con", dc: 12 }, effects: [{ kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" }] }],
};

describe("events with effects in the runner's store", () => {
  beforeEach(() => setActivePinia(createPinia()));

  function fightOf() {
    const store = useEncounterRunStore();
    store.combatants = [creature("a"), creature("b")];
    store.events = [gas];
    store.started = true;
    store.round = 1;
    return store;
  }

  // Firing changes nothing yet: the entry waits in the store, where the DM's list reads it from.
  it("fails if firing an event with an effect changes a creature, or the store does not hold the waiting entry", () => {
    const store = fightOf();
    store.fireEvent("gas");
    expect(store.pendingEvents.map((p) => p.id)).toEqual(["gas:0"]);
    expect(store.combatants.every((c) => c.fight_effects === undefined)).toBe(true);
  });

  it("fails if applying moves the entry onto the creatures and does not list the effect once for all who carry it", () => {
    const store = fightOf();
    store.fireEvent("gas");
    store.dispatch({ type: "apply_event", id: "gas:0", instanceIds: ["a", "b"] });
    expect(store.pendingEvents).toEqual([]);
    expect(store.fightEffects).toEqual([{ id: "gas:0", label: "Poison gas", names: ["a", "b"] }]);
    store.dispatch({ type: "end_fight_effect", id: "gas:0" });
    expect(store.fightEffects).toEqual([]);
  });

  it("fails if resetting the store leaves a waiting event for the next fight", () => {
    const store = fightOf();
    store.fireEvent("gas");
    store.reset();
    expect(store.pendingEvents).toEqual([]);
  });
});
