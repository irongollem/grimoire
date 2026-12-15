// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerTurnSection from "./RunnerTurnSection.vue";

const mocks = vi.hoisted(() => ({
  walk: 30 as number | null,
  turn: { input: null as null | { turnKey: () => string; combatant: () => RunCombatant | null } },
}));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: { value: [] } }) }));
vi.mock("@/composables/encounters/useActionResolution", () => ({ useActionResolution: () => ({ creatureFor: () => ({}), rollConditionSave: vi.fn() }) }));
vi.mock("@/composables/encounters/useCombatantSpeeds", () => ({ useCombatantSpeeds: () => ({ walkingFeetOf: () => mocks.walk }) }));
vi.mock("@/composables/encounters/useEventSaves", () => ({
  useTurnPrompts: (input: { turnKey: () => string; combatant: () => RunCombatant | null }) => {
    mocks.turn.input = input;
    return { prompts: ref({ start: [], end: [] }), results: ref({}), rolling: ref(false), roll: vi.fn() };
  },
}));

const ogre = (extra: Partial<RunCombatant> = {}): RunCombatant =>
  ({ instance_id: "ogre", type: "monster", name: "Ogre", faction_id: "e", initiative: 10, hp: 12, max_hp: 20, ac: "14", conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, ...extra }) as unknown as RunCombatant;

function mountSection(hasMap: boolean, c = ogre()) {
  const store = useEncounterRunStore();
  store.combatants = [c];
  return mount(RunnerTurnSection, { props: { combatant: c, hasMap }, global: { stubs: { TurnSavePrompts: true } } });
}

describe("RunnerTurnSection", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.walk = 30;
  });

  // Bug caught: a fight without a map showed a Move line and a Back to start that move nothing.
  it("fails if a fight without a map shows the Move line", () => {
    const w = mountSection(false);
    expect(w.find("[data-testid=turn-card-moving]").exists()).toBe(false);
    expect(w.text()).not.toContain("Back to start");
    expect(mountSection(true).find("[data-testid=move-bar]").exists()).toBe(true);
  });

  // Bug caught: a bar against an unknown speed (0) read as full.
  it("fails if an unknown speed draws a bar", () => {
    mocks.walk = null;
    const w = mountSection(true);
    expect(w.find("[data-testid=move-bar]").exists()).toBe(false);
    expect(w.get("[data-testid=turn-card-moving]").text()).toContain("Speed unknown");
  });

  it("fails if Back to start is live with nothing to undo, or does not emit", async () => {
    const w = mountSection(true);
    const back = () => w.findAll("button").find((b) => b.text() === "Back to start")!;
    expect(back().attributes("disabled")).toBeDefined();
    useEncounterRunStore().moveHistory = { ogre: [{ x: 1, y: 1 }] } as never;
    await flushPromises();
    await back().trigger("click");
    expect(w.emitted("back-to-start")).toHaveLength(1);
  });

  // Bug caught: the saves were keyed on something else, so a re-render mid-turn re-asked them or a new turn kept the old answers.
  it("fails if the turn's save prompts are not keyed on round and turn", () => {
    const store = useEncounterRunStore();
    mountSection(true);
    store.round = 3;
    store.activeIndex = 2;
    expect(mocks.turn.input?.turnKey()).toBe("3:2");
  });

  it("fails if Reaction is offered here a second time, or Action and Bonus are not", () => {
    const labels = mountSection(false).findAll("button").map((b) => b.text());
    expect(labels).toContain("Action");
    expect(labels).toContain("Bonus action");
    expect(labels).not.toContain("Reaction");
  });

  it("fails if Next turn does not advance the fight", async () => {
    const w = mountSection(false);
    const store = useEncounterRunStore();
    const next = vi.spyOn(store, "passTurn").mockResolvedValue(undefined as never);
    await w.get("[data-testid=turn-next]").trigger("click");
    expect(next).toHaveBeenCalledTimes(1);
  });
});
