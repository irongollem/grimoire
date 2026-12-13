// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunCombatant } from "@/types/encounter.types";

const store = vi.hoisted(() => ({
  adjustHp: vi.fn(() => "ok"),
  setHp: vi.fn(),
  setMaxHp: vi.fn(),
  setTempHp: vi.fn(),
  toggleSurprised: vi.fn(),
  cycleRevealState: vi.fn(),
  factions: [] as unknown[],
  sortedCombatants: [] as unknown[],
  availableMonsters: [] as unknown[],
  round: 1,
}));

vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => store }));
vi.mock("@/composables/party/useParty", async () => {
  const { ref: r } = await import("vue");
  return { useParty: () => ({ data: r([{ id: "pm", wildshape_state: null, current_hp: 0 }]) }) };
});
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ useAutoDiscoverMonsters: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ concentrationAfterDamage: vi.fn() }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: () => 10 }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn() }) }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  store.round = 1;
});

const monster = (instance_id: string, extra: Partial<RunCombatant> = {}): RunCombatant =>
  ({ instance_id, type: "monster", name: instance_id, hp: 7, max_hp: 7, temp_hp: 0, conditions: [], ...extra }) as unknown as RunCombatant;

import CombatantHpBox from "./CombatantHpBox.vue";

const mountBox = (c: RunCombatant) => mount(CombatantHpBox, { props: { combatant: c } });

describe("CombatantHpBox", () => {
  // A blank current-HP field means "never mind", not 0 HP (it would kill the monster).
  it("a typed current HP goes to the fight, and a blank field changes nothing", async () => {
    const w = mountBox(monster("goblin"));
    const hp = w.get("input[aria-label='Current HP']");
    await hp.setValue("3");
    await hp.trigger("change");
    expect(store.setHp).toHaveBeenCalledWith("goblin", 3);
    store.setHp.mockClear();
    await hp.setValue("");
    await hp.trigger("change");
    expect(store.setHp).not.toHaveBeenCalled();
  });

  // A character's max edit is this fight's number: it goes to the run store, never to a sheet write.
  it("a max-HP edit on a character changes this fight's number", async () => {
    const w = mountBox(monster("mira", { type: "player", party_member_id: "pm", hp: 5, max_hp: 20 }));
    const max = w.get("input[aria-label='Max HP']");
    await max.setValue("25");
    await max.trigger("change");
    expect(store.setMaxHp).toHaveBeenCalledWith("mira", 25);
  });

  it("a max-HP of 0 is refused", async () => {
    const w = mountBox(monster("goblin"));
    const max = w.get("input[aria-label='Max HP']");
    await max.setValue("0");
    await max.trigger("change");
    expect(store.setMaxHp).not.toHaveBeenCalled();
  });

  it("the -1 and +1 buttons land as one write after the debounce", async () => {
    vi.useFakeTimers();
    try {
      const w = mountBox(monster("goblin"));
      await w.get("button[aria-label='Lose 1 HP']").trigger("click");
      await w.get("button[aria-label='Lose 1 HP']").trigger("click");
      vi.advanceTimersByTime(600);
      expect(store.adjustHp.mock.calls).toEqual([["goblin", -2]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows temp HP when there is some, and nothing when there is not", () => {
    expect(mountBox(monster("a", { temp_hp: 4 })).get("[data-testid=temp-hp]").text()).toBe("+4");
    expect(mountBox(monster("b")).get("[data-testid=temp-hp]").text()).toBe("");
  });
});
