// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { inject, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RUNNER_ROLL_CONTEXT } from "@/components/encounters/runnerResolve";
import { useRunnerRollVisibility } from "@/composables/encounters/useRunnerRollVisibility";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { TrapEntry } from "@/types/trap.types";
import RunnerEntityDetail from "./RunnerEntityDetail.vue";

const mocks = vi.hoisted(() => ({ promptRoll: vi.fn(), companions: [] as unknown[], confirm: vi.fn() }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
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

/** Shows what the card provides to its action list, as the real list reads it. */
const ActionListProbe = {
  setup() {
    const ctx = inject(RUNNER_ROLL_CONTEXT);
    return { ctx };
  },
  template: "<div data-testid='action-list'>{{ ctx?.rollMode.value }}|{{ ctx?.silent.value }}</div>",
};

function mountPanel(traps: TrapEntry[] = [], extraStubs: Record<string, unknown> = {}) {
  const store = useEncounterRunStore();
  store.combatants = [combatant("captain"), combatant("wolf")];
  store.availableMonsters = monsters;
  store.traps = traps;
  return mount(RunnerEntityDetail, {
    props: { selectedId: "captain", selectedTrapId: null, monsters, partyMembers: [] },
    global: {
      stubs: {
        RunnerPanelHead: true,
        RunnerManageBlock: true,
        RunnerTurnSection: true,
        DmNoteBox: true,
        ...extraStubs,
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
    mocks.confirm.mockReset();
    useRunnerRollVisibility().hidden.value = false;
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
    useRunnerRollVisibility().hidden.value = true;
    w.findComponent({ name: "RunnerMonsterPanel" }).vm.$emit("roll-d20", { label: "STR check", modifier: 2, test: { roll: "check", ability: "str" } });
    await flushPromises();
    expect(w.find(".roll-result-banner").exists()).toBe(true);
    // Bug caught: a roll made while rolls were hidden showed no "hidden" mark.
    expect(w.findComponent({ name: "RunnerRollBanner" }).props("lastCheck")).toMatchObject({ hidden: true });
    await w.setProps({ selectedId: "wolf" });
    expect(w.findComponent({ name: "RunnerRollBanner" }).props("lastCheck")).toBeNull();
    expect(toggle.props("rollMode")).toBe("normal");
    // Whether rolls are hidden is the DM's for the whole fight.
    expect(useRunnerRollVisibility().hidden.value).toBe(true);
  });

  // A trap has no mode toggle, so a mode left over from a creature would bear on the trap's roll unseen.
  it("fails if Advantage set for a creature applies to a trap's roll", async () => {
    mocks.promptRoll.mockResolvedValue(null);
    const trap = { id: "t1", name: "Pit", trap_type: "mechanical", detection_dc: 12 } as unknown as TrapEntry;
    const w = mountPanel([trap]);
    w.findComponent({ name: "RunnerRollModeToggle" }).vm.$emit("update:rollMode", "advantage");
    await w.setProps({ selectedId: null, selectedTrapId: "t1" });
    await w.get("[data-testid=trap-check-detect]").trigger("click");
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ mode: "normal" }));
  });

  // The turn moves under a pinned card: store.round/activeIndex change while the same creature stays on show.
  it("fails if Advantage survives into the next turn on a pinned card", async () => {
    mocks.promptRoll.mockResolvedValue({ total: 17, breakdown: [{ val: 15 }], isCrit: false, isFumble: false });
    const w = mountPanel();
    const toggle = w.findComponent({ name: "RunnerRollModeToggle" });
    toggle.vm.$emit("update:rollMode", "advantage");
    w.findComponent({ name: "RunnerMonsterPanel" }).vm.$emit("roll-d20", { label: "STR check", modifier: 2, test: { roll: "check", ability: "str" } });
    await flushPromises();
    expect(toggle.props("rollMode")).toBe("advantage");
    useEncounterRunStore().activeIndex = 1;
    await flushPromises();
    expect(toggle.props("rollMode")).toBe("normal");
    expect(w.findComponent({ name: "RunnerRollBanner" }).props("lastCheck")).toBeNull();
  });

  it("fails if a round turning over leaves Advantage on the card", async () => {
    const w = mountPanel();
    const toggle = w.findComponent({ name: "RunnerRollModeToggle" });
    toggle.vm.$emit("update:rollMode", "disadvantage");
    await flushPromises();
    useEncounterRunStore().round = 2;
    await flushPromises();
    expect(toggle.props("rollMode")).toBe("normal");
  });

  describe("the turn section", () => {
    function startFight(w: ReturnType<typeof mountPanel>) {
      const store = useEncounterRunStore();
      store.combatants = [{ ...combatant("captain"), initiative: 15 }, { ...combatant("wolf"), initiative: 5 }];
      store.started = true;
      store.activeIndex = 0;
      return { store, w };
    }

    // Bug caught: the section showed on whoever was picked, so a Move bar and Next turn sat on a creature whose turn it is not.
    it("fails if the section shows for a creature whose turn it is not, or before the fight starts", async () => {
      const w = mountPanel();
      const { store } = startFight(w);
      await flushPromises();
      expect(w.findComponent({ name: "RunnerTurnSection" }).exists()).toBe(true);
      await w.setProps({ selectedId: "wolf" });
      expect(w.findComponent({ name: "RunnerTurnSection" }).exists()).toBe(false);
      store.started = false;
      await w.setProps({ selectedId: "captain" });
      expect(w.findComponent({ name: "RunnerTurnSection" }).exists()).toBe(false);
    });

    it("hands hasMap and back-to-start through", async () => {
      const w = mountPanel();
      startFight(w);
      await w.setProps({ hasMap: true });
      const section = w.findComponent({ name: "RunnerTurnSection" });
      expect(section.props("hasMap")).toBe(true);
      section.vm.$emit("back-to-start");
      expect(w.emitted("back-to-start")).toHaveLength(1);
    });

    // Bug caught (the old turn card): the active creature's actions rolled plain and public whatever the DM had set.
    it("fails if the active creature's action list rolls without the DM's mode and hidden setting", async () => {
      const w = mountPanel([], { RunnerActionList: ActionListProbe });
      startFight(w);
      await flushPromises();
      expect(w.get("[data-testid=action-list]").text()).toBe("normal|false");
      w.findComponent({ name: "RunnerRollModeToggle" }).vm.$emit("update:rollMode", "advantage");
      useRunnerRollVisibility().hidden.value = true;
      await flushPromises();
      expect(w.get("[data-testid=action-list]").text()).toBe("advantage|true");
    });

    // Bug caught: the legendary tracker lived only in the type panel the turn card replaced, so the active boss lost it.
    it("fails if the active creature's card has no legendary tracker", async () => {
      const w = mountPanel();
      const { store } = startFight(w);
      store.combatants = store.combatants.map((c) => (c.instance_id === "captain" ? { ...c, legendary_action_cap: 3, legendary_actions_remaining: 3 } : c));
      await flushPromises();
      expect(w.findComponent({ name: "RunnerTurnSection" }).exists()).toBe(true);
      expect(w.findComponent({ name: "RunnerLegendaryActions" }).exists()).toBe(true);
    });

    // Bug caught: a hero's DM ruling control sat in the type panel, so an active hero card without it left the ruling unreachable.
    it("fails if the active hero's card drops the type panel that holds the DM ruling", async () => {
      const member = { id: "m1", name: "Bram" } as unknown as PartyMember;
      const w = mountPanel([], { RunnerPcPanel: { props: ["member"], template: "<div data-testid='pc-panel'>{{ member.name }}</div>" } });
      const store = useEncounterRunStore();
      store.combatants = [{ ...combatant("bram"), type: "player", monster_id: undefined, party_member_id: "m1", initiative: 20 }];
      store.started = true;
      await w.setProps({ selectedId: "bram", partyMembers: [member] });
      expect(w.findComponent({ name: "RunnerTurnSection" }).exists()).toBe(true);
      expect(w.get("[data-testid=pc-panel]").text()).toBe("Bram");
    });
  });

  describe("Remove from the fight", () => {
    // Bug caught: Remove acted on a click with no confirm, and a cancelled one still took the creature out.
    it("fails if a cancelled confirm removes the creature, or a confirmed one does not", async () => {
      const w = mountPanel();
      const store = useEncounterRunStore();
      const remove = vi.spyOn(store, "removeCombatant").mockImplementation(() => {});
      mocks.confirm.mockResolvedValue(false);
      w.findComponent({ name: "RunnerPanelHead" }).vm.$emit("remove");
      await flushPromises();
      expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining("captain from this fight"), expect.anything());
      expect(remove).not.toHaveBeenCalled();
      mocks.confirm.mockResolvedValue(true);
      w.findComponent({ name: "RunnerPanelHead" }).vm.$emit("remove");
      await flushPromises();
      expect(remove).toHaveBeenCalledWith("captain");
    });
  });
});
