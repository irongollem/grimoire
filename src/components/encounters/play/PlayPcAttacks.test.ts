// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import type { RollResult } from "@/lib/dice/dice";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { attackAsk } from "@/composables/encounters/runnerD20";

const promptRoll = vi.fn();
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/composables/encounters/useFlanking", async () => (await import("@/test/optionalRulesFake")).flankingFake());
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@/composables/rules/useRuleset", () => ({
  useTableRuleset: () => ({ ruleset: ref("2014") }),
  provideCharacterRuleset: () => undefined,
}));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useMemberGrants: () => ({ granted: ref([]), settled: () => Promise.resolve() }),
}));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: ref(true) }) }));
vi.mock("@/composables/encounters/useRunnerPcAttacks", () => ({ useRunnerPcAttacks: () => ({ features: {}, profBonus: 2, abilityMod: () => 0 }) }));

import PlayPcAttacks from "./PlayPcAttacks.vue";

const roll: RollResult = { total: 12, label: "", modifier: 0, breakdown: [{ val: 10, dropped: false }], isCrit: false, isFumble: false };
const member = { id: "pm", class_choices: {}, level: 3, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } as PartyMember;

function mountWith(conditions: RunCombatant["conditions"]) {
  const store = useEncounterRunStore();
  const combatant = {
    instance_id: "mira", type: "player", name: "Mira", faction_id: "players", initiative: 5, hp: 10, max_hp: 10, ac: "14",
    conditions, curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, party_member_id: "pm",
  } as RunCombatant;
  store.combatants = [combatant];
  return mount(PlayPcAttacks, {
    props: { member, combatant, senderName: "Mira" },
    global: {
      stubs: {
        RunnerPcAttacks: { emits: ["roll-d20"], template: "<button @click=\"$emit('roll-d20', ask)\" />", data: () => ({ ask: attackAsk("Rapier", 5, { delivery: "melee", with: "weapon" }) }) },
      },
    },
  });
}

describe("PlayPcAttacks", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    promptRoll.mockReset().mockResolvedValue(roll);
  });

  // Bug caught: the turn card rolled a character's attack with no conditions, so a poisoned character attacked straight.
  it("rolls the attack at disadvantage when the combatant is Poisoned", async () => {
    await mountWith([{ name: "Poisoned" }]).get("button").trigger("click");
    await vi.waitFor(() => expect(promptRoll).toHaveBeenCalled());
    expect(promptRoll.mock.calls[0][0]).toMatchObject({ modes: ["disadvantage"], modifier: 5, label: "Rapier Attack" });
  });

  it("rolls it straight when the combatant has no conditions", async () => {
    await mountWith([]).get("button").trigger("click");
    await vi.waitFor(() => expect(promptRoll).toHaveBeenCalled());
    expect(promptRoll.mock.calls[0][0].modes).toEqual([]);
  });
});
