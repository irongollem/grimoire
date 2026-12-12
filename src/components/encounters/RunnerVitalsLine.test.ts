import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { computed, reactive, toValue } from "vue";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerVitalsLine from "./RunnerVitalsLine.vue";

const mocks = vi.hoisted(() => ({ store: { started: true, availableNpcs: [], toggleReaction: vi.fn() }, adjust: vi.fn() }));

vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => mocks.store }));
// The real speed rule over the sources the line hands it, without the features and gear a character would add.
vi.mock("@/composables/encounters/useCombatantSpeeds", async () => {
  const { combatantSpeeds } = await import("@/rules/fight/combatantSpeeds");
  return {
    useCombatantSpeeds: (sources: { companions?: () => readonly Companion[] }) => ({
      speedsOf: (c: RunCombatant) =>
        combatantSpeeds(c, { monsters: [], npcs: [], members: [], companions: sources.companions?.() }, { extras: {}, ruleset: "2024" }),
    }),
  };
});
vi.mock("@/composables/party/useHpMax", () => ({ useHpMax: () => ({ hpFor: () => ({ tip: "" }) }) }));
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: (get: () => RunCombatant) => ({
    displayHp: computed(() => toValue(get).hp),
    displayMaxHp: computed(() => toValue(get).max_hp),
    displayTempHp: computed(() => 0),
    displayAc: computed(() => "15"),
    handleAdjustHp: mocks.adjust,
  }),
}));

const captain = (over: Partial<RunCombatant> = {}) =>
  reactive({ instance_id: "cap", type: "monster", name: "Bandit Captain", hp: 52, max_hp: 65, conditions: [], ...over }) as unknown as RunCombatant;

const mountLine = (combatant: RunCombatant, companions: Companion[] = []) =>
  mount(RunnerVitalsLine, { props: { combatant, monsters: [], partyMembers: [], companions } });

describe("RunnerVitalsLine", () => {
  beforeEach(() => {
    mocks.store.started = true;
  });

  it("fails if the panel shows the stat block's printed HP instead of current HP", () => {
    expect(mountLine(captain()).find("[data-testid=vitals-hp]").text()).toContain("52 / 65");
  });

  it("fails if a stepper moves HP the wrong way", async () => {
    const line = mountLine(captain());
    await line.find("[aria-label='Lose 1 HP']").trigger("click");
    expect(mocks.adjust).toHaveBeenLastCalledWith(-1);
    await line.find("[aria-label='Gain 1 HP']").trigger("click");
    expect(mocks.adjust).toHaveBeenLastCalledWith(1);
  });

  it("fails if the Reaction chip does not mark the shown creature, or shows before the fight starts", async () => {
    await mountLine(captain()).find("[data-testid=vitals-reaction]").trigger("click");
    expect(mocks.store.toggleReaction).toHaveBeenCalledWith("cap");
    mocks.store.started = false;
    expect(mountLine(captain()).find("[data-testid=vitals-reaction]").exists()).toBe(false);
  });

  it("fails if a companion's speed is lost, or ignores its conditions", () => {
    const hawk = [{ id: "h1", stat_block: { speed: "40 ft." } }] as unknown as Companion[];
    const speed = (conditions: RunCombatant["conditions"]) =>
      mountLine(captain({ type: "player", monster_id: undefined, companion_id: "h1", conditions }), hawk).get("[data-testid=vitals-speed]").text();
    expect(speed([])).toContain("40 ft");
    expect(speed([{ name: "Grappled" }])).toContain("0 ft");
  });
});
