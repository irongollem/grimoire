// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import RunnerInitiativeField from "./RunnerInitiativeField.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

const hero = (initiative: number | null): RunCombatant => ({
  instance_id: "p", type: "player", party_member_id: "pm-1", name: "Mira", faction_id: "f", initiative, hp: 10, max_hp: 10,
  ac: "12", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0,
});

const mountField = (initiative: number | null) => mount(RunnerInitiativeField, { props: { combatant: hero(initiative) } });

describe("RunnerInitiativeField in a fight under way", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useEncounterRunStore();
    store.started = true;
    store.round = 3;
  });

  // #1437: with no lobby, a slow player's blank value had no way to be rolled once the fight began.
  it("rolls for a blank value in any round", async () => {
    const roll = vi.spyOn(useEncounterRunStore(), "rollInitiative").mockResolvedValue(undefined);
    await mountField(null).get("button").trigger("click");
    expect(roll).toHaveBeenCalledWith("p");
  });

  // A die beside a set value would re-roll it on one stray click and reorder the turn under everyone.
  it("has no die beside a set value, which stays editable", async () => {
    const set = vi.spyOn(useEncounterRunStore(), "setInitiative").mockImplementation(() => {});
    const w = mountField(12);
    expect(w.find("button").exists()).toBe(false);
    await w.get("input").setValue("17");
    expect(set).toHaveBeenCalledWith("p", 17);
  });
});

describe("RunnerInitiativeField read-only (editable=false)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const store = useEncounterRunStore();
    store.started = true;
  });

  // The card shows the order without an entry box; a tie must still be marked there or the DM cannot see a Dexterity call was made.
  it("shows the number and the tie marker, with no input", () => {
    const store = useEncounterRunStore();
    vi.spyOn(store, "tiedInstanceIds", "get").mockReturnValue(new Set(["p"]));
    const w = mount(RunnerInitiativeField, { props: { combatant: hero(14), editable: false } });
    expect(w.find("input").exists()).toBe(false);
    expect(w.get("[data-testid=row-init]").text()).toContain("14");
    expect(w.text()).toContain("tie");
  });

  it("shows no tie marker for an untied value", () => {
    const w = mount(RunnerInitiativeField, { props: { combatant: hero(14), editable: false } });
    expect(w.text()).not.toContain("tie");
  });

  // A blank value in a read-only card must stay rollable, or a slow player is stuck without an initiative.
  it("still offers the die for a blank value", () => {
    const w = mount(RunnerInitiativeField, { props: { combatant: hero(null), editable: false } });
    expect(w.find("button").exists()).toBe(true);
  });
});
