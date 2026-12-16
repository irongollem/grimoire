import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
const g = vi.hoisted(() => ({
  features: undefined as unknown,
  level: undefined as number | undefined,
  landed: false,
  started: vi.fn(),
  stopped: vi.fn(),
  gear: [] as unknown[],
  gearReady: true,
}));

vi.mock("@/composables/party/useWornGear", async () => {
  const { computed } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => g.gear, isReady: computed(() => g.gearReady) }) };
});

// The wolf's block, which a shaped character's roll reads.
vi.mock("@/composables/monsters/usePlayerMonstersByIds", async () => { const { ref } = await import("vue"); return {
  usePlayerMonstersByIds: () => ({ data: { value: new Map([["wolf", { stat_block: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } }]]) }, isLoading: ref(false) }),
}; });
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/composables/party/useJackOfAllTrades", async () => {
  const { computed, onScopeDispose } = await import("vue");
  return {
    useJackOfAllTrades: () => {
      g.started();
      onScopeDispose(() => g.stopped());
      return {
        features: computed(() => (g.landed ? g.features : undefined)),
        level: computed(() => (g.landed ? g.level : undefined)),
        settled: () => { g.landed = true; return Promise.resolve(); },
      };
    },
  };
});

import { useFightEffectsStore } from "@/stores/fightEffects";
import { useRollsAtTheRoll } from "./useRollsAtTheRoll";

const member = { id: "pm", class_choices: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [] } as unknown as PartyMember;
const levelBonus = { feature: { id: "lv", name: "Scholar" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack" }, add: [{ kind: "level", of: "character" }] }] } };

function host() {
  let withRolls!: ReturnType<typeof useRollsAtTheRoll>;
  mount(defineComponent({ setup() { withRolls = useRollsAtTheRoll(); return () => h("div", ref(0).value); } }));
  return withRolls;
}

beforeEach(() => {
  vi.clearAllMocks();
  g.landed = false;
  g.features = [levelBonus];
  g.level = 4;
  g.gear = [];
  g.gearReady = true;
});

// A roll reads what the fight's events do to the character from a store, which a test of the roll holds empty.
beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useRollsAtTheRoll", () => {
  it("reads nothing until a roll is made", () => {
    // Bug caught: a caller mounted at boot started the grants read when it was set up.
    host();
    expect(g.started).not.toHaveBeenCalled();
  });

  it("waits for the grants, so the roll sees the features that load, and their level", async () => {
    // Bug caught: the roll scored on the stand-in while the rows load (no features, no level), a total the chat keeps.
    const rolls = await host()(member, async (r) => r.attack().bonus);
    expect(rolls).toBe(4);
  });

  // DMG 2014 ch. 7 "Ring of Protection". Bug caught: a concentration save (rolled where no sheet is mounted) scored without the
  // character's gear, one short of the sheet's own Constitution save.
  it("hands the roll the worn ring's save bonus, and not while a Wild Shape form is worn", async () => {
    g.gear = [{ slot: "ring", attuned: true, equipped: true, identified: true, item: { id: "r", name: "Ring of Protection", item_type: "ring", armor: null, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] } } }];
    expect(await host()(member, async (r) => r.save("con", { kind: "concentration" }).bonus)).toBe(1);
    expect(await host()({ ...member, wildshape_state: { monster_id: "wolf" } } as unknown as PartyMember, async (r) => r.save("con", { kind: "concentration" }).bonus)).toBe(0);
  });

  // Bug caught: the DM's roll for a character read the player's store of fight effects (empty on that screen) and the sheet's conditions.
  it("rolls with the combatant's own effects and conditions when it is given one, and then not the store's", async () => {
    const effects = (value: number) => [{ id: "gas:0", label: "Gas", shown: true, effects: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value }] }] }];
    useFightEffectsStore().set({ pm: effects(-5) as never });
    const save = async (r: { save: (a: "con") => { bonus: number }; creature: () => { conditions: readonly { name: string }[] } }) => ({ bonus: r.save("con").bonus, conditions: r.creature().conditions.map((c) => c.name) });
    expect(await host()(member, save, { conditions: [{ name: "Prone" }] as never, fight_effects: effects(-2) as never })).toEqual({ bonus: -2, conditions: ["Prone"] });
    expect(await host()(member, save, { conditions: [] })).toEqual({ bonus: 0, conditions: [] });
    expect(await host()(member, save)).toEqual({ bonus: -5, conditions: [] });
  });

  // Bug caught: a gear read that never lands (an error) hanging the roll for ever.
  it("scores the roll without the gear when it never loads, rather than hang", async () => {
    vi.useFakeTimers();
    try {
      g.gearReady = false;
      const rolled = host()(member, async (r) => r.save("con").bonus);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await rolled).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops reading when the roll is done, even when it throws", async () => {
    // Bug caught: the observers of a one-off roll left running for the life of the page.
    await host()(member, async () => 1);
    expect(g.stopped).toHaveBeenCalledTimes(1);
    await expect(host()(member, async () => { throw new Error("cancelled"); })).rejects.toThrow("cancelled");
    expect(g.stopped).toHaveBeenCalledTimes(2);
  });

  it("refuses to be set up outside a component, where no app context can carry the queries", () => {
    expect(() => useRollsAtTheRoll()).toThrow("component");
  });
});
