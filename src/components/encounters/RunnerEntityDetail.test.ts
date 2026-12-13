// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { TrapEntry } from "@/types/trap.types";
import RunnerEntityDetail from "./RunnerEntityDetail.vue";

const mocks = vi.hoisted(() => ({ promptRoll: vi.fn(), companions: [] as unknown[] }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/rules/useRuleset", async (orig) => ({ ...(await orig<object>()), useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn(), sendSystemMessage: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useCompanions: () => ({ data: ref(mocks.companions) }) }));
vi.mock("@/composables/party/useMemberClassLabels", () => ({ useMemberClassLabels: () => ({ labelOf: () => "" }) }));
vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => ({
  ...(await orig<object>()),
  useMemberGrants: () => ({ granted: ref([]), settled: () => Promise.resolve() }),
}));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: ref(true) }) }));
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());

function monster(id: string, attack: string): Monster {
  return {
    id,
    name: id,
    size: "medium",
    monster_type: "humanoid",
    stat_block: {
      str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
      defenses: { resistances: [], vulnerabilities: [], immunities: [], condition_immunities: [] },
      actions: [
        {
          name: attack,
          description: attack,
          structured: { kind: "attack", source: "manual", attack: { delivery: "melee", bonus: 4, reach: 5, hit: [{ dice: "1d6+2", type: "slashing" }] } },
        },
      ],
    },
  } as unknown as Monster;
}

const monsters = [monster("captain", "Scimitar"), monster("wolf", "Bite")];

function combatant(id: string): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative: 10, hp: 10, max_hp: 10, ac: "12",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, monster_id: id,
  };
}

function mountPanel(traps: TrapEntry[] = []) {
  const store = useEncounterRunStore();
  store.combatants = [combatant("captain"), combatant("wolf")];
  store.availableMonsters = monsters;
  store.traps = traps;
  return mount(RunnerEntityDetail, {
    props: { selectedId: "captain", selectedTrapId: null, monsters, partyMembers: [] },
    global: {
      stubs: {
        RunnerPanelHead: true,
        RunnerVitalsLine: true,
        DmNoteBox: true,
        RunnerResolvePanel: { props: ["attacker", "entry"], template: "<div data-testid='resolve'>{{ attacker.name }} {{ entry.name }}</div>" },
      },
    },
  });
}

describe("RunnerEntityDetail, when the panel moves to another creature (#1437)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    mocks.promptRoll.mockReset();
    mocks.companions = [];
  });

  it.each(["npc", "companion"] as const)("fails if a resolve panel opened on one %s survives onto the next", async (kind) => {
    const blocks = [monster("first", "Scimitar"), monster("second", "Bite")];
    mocks.companions = blocks.map((m) => ({ id: m.id, companion_type: "familiar", stat_block: m.stat_block }));
    const w = mountPanel();
    const store = useEncounterRunStore();
    store.availableNpcs = blocks as unknown as typeof store.availableNpcs;
    store.combatants = blocks.map((m) =>
      kind === "npc"
        ? { ...combatant(m.id), monster_id: undefined, npc_id: m.id }
        : { ...combatant(m.id), type: "player" as const, monster_id: undefined, companion_id: m.id },
    );
    await w.setProps({ selectedId: "first" });
    await w.get("[data-testid=use-Scimitar-Attack]").trigger("click");
    expect(w.find("[data-testid=resolve]").exists()).toBe(true);
    await w.setProps({ selectedId: "second" });
    expect(w.find("[data-testid=use-Bite-Attack]").exists()).toBe(true);
    expect(w.find("[data-testid=resolve]").exists()).toBe(false);
  });

  // Bug: selecting a creature the DM made up says "No stat block available" and offers no attack.
  it("fails if a made-up creature shows no actions", async () => {
    const w = mountPanel();
    useEncounterRunStore().combatants = [{ ...combatant("thug"), monster_id: undefined, stat_block: monster("thug", "Cudgel").stat_block }];
    await w.setProps({ selectedId: "thug" });
    expect(w.find("[data-testid=use-Cudgel-Attack]").exists()).toBe(true);
  });

  // Bug: the open Scimitar panel stayed up over the next creature, and its first roll spent the Captain's entry.
  it("fails if a resolve panel opened on one creature survives onto the next", async () => {
    const w = mountPanel();
    await w.get("[data-testid=use-Scimitar-Attack]").trigger("click");
    expect(w.find("[data-testid=resolve]").exists()).toBe(true);
    await w.setProps({ selectedId: "wolf" });
    expect(w.find("[data-testid=resolve]").exists()).toBe(false);
  });

  it("fails if Advantage, or the last roll's banner, carries over to the next creature", async () => {
    mocks.promptRoll.mockResolvedValue({ total: 17, breakdown: [{ val: 15 }], isCrit: false, isFumble: false });
    const w = mountPanel();
    const toggle = w.findComponent({ name: "RunnerRollModeToggle" });
    toggle.vm.$emit("update:rollMode", "advantage");
    toggle.vm.$emit("update:chatMode", "silent");
    w.findComponent({ name: "RunnerMonsterPanel" }).vm.$emit("roll-d20", { label: "STR check", modifier: 2, test: { roll: "check", ability: "str" } });
    await flushPromises();
    expect(w.find(".roll-result-banner").exists()).toBe(true);
    await w.setProps({ selectedId: "wolf" });
    expect(w.findComponent({ name: "RunnerRollBanner" }).props("lastCheck")).toBeNull();
    expect(toggle.props("rollMode")).toBe("normal");
    // The chat setting is the DM's for the whole fight.
    expect(toggle.props("chatMode")).toBe("silent");
  });

  // A trap has no mode toggle, so a mode left over from a creature would bear on the trap's roll unseen.
  it("fails if Advantage set for a creature applies to a trap's roll", async () => {
    mocks.promptRoll.mockResolvedValue(null);
    const trap = { id: "t1", name: "Pit", trap_type: "mechanical", detection_dc: 12 } as unknown as TrapEntry;
    const w = mountPanel([trap]);
    w.findComponent({ name: "RunnerRollModeToggle" }).vm.$emit("update:rollMode", "advantage");
    await w.setProps({ selectedId: null, selectedTrapId: "t1" });
    await w.get(".detail-check-btn").trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ mode: "normal" }));
  });
});
