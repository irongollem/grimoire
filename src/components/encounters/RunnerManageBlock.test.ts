// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

const store = vi.hoisted(() => ({
  adjustHp: vi.fn(() => "ok"),
  setHp: vi.fn(),
  setMaxHp: vi.fn(),
  setTempHp: vi.fn(),
  toggleSurprised: vi.fn(),
  toggleReaction: vi.fn(),
  cycleRevealState: vi.fn(),
  setDeathSaves: vi.fn(),
  factions: [] as unknown[],
  sortedCombatants: [] as unknown[],
  availableMonsters: [] as unknown[],
  availableNpcs: [] as unknown[],
  started: true,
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
vi.mock("@/composables/encounters/useCombatantSpeeds", () => ({ useCombatantSpeeds: () => ({ speedsOf: () => null }) }));

import RunnerManageBlock from "./RunnerManageBlock.vue";

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  store.round = 1;
  store.started = true;
});

const creature = (instance_id: string, extra: Partial<RunCombatant> = {}): RunCombatant =>
  ({ instance_id, type: "monster", name: instance_id, hp: 7, max_hp: 7, temp_hp: 0, ac: "12", conditions: [], death_saves: { successes: 0, failures: 0 }, ...extra }) as unknown as RunCombatant;
const hero = (extra: Partial<RunCombatant> = {}) => creature("bram", { type: "player", party_member_id: "pm", ...extra });

const mountBlock = (c: RunCombatant) =>
  mount(RunnerManageBlock, {
    props: { combatant: c, monsters: [], partyMembers: [] },
    global: { stubs: { RunnerConditionBadges: true, RunnerInitiativeField: true } },
  });
const button = (w: ReturnType<typeof mountBlock>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

describe("RunnerManageBlock", () => {
  // Bug caught: Dmg with nothing typed wrote a 0 hit (a flash, and a failed death save on a hero at 0).
  it("fails if Dmg with an empty amount dispatches anything", async () => {
    const w = mountBlock(creature("goblin"));
    await button(w, "Dmg").trigger("click");
    expect(store.adjustHp).not.toHaveBeenCalled();
  });

  it("fails if a hit does not land on the typed amount and clear the box", async () => {
    const w = mountBlock(creature("goblin"));
    const input = w.get("input[aria-label='Amount']");
    await input.setValue("50");
    await button(w, "Dmg").trigger("click");
    expect(store.adjustHp).toHaveBeenCalledWith("goblin", -50, { critical: false });
    expect((input.element as HTMLInputElement).value).toBe("");
  });

  // Bug caught: the card is one component that moves between creatures, so damage typed for A landed on B.
  it("fails if an amount typed for one creature is still there when the card moves to the next", async () => {
    const w = mountBlock(creature("a"));
    const input = w.get("input[aria-label='Amount']");
    await input.setValue("9");
    await w.setProps({ combatant: creature("b") });
    await nextTick();
    expect((input.element as HTMLInputElement).value).toBe("");
    await button(w, "Dmg").trigger("click");
    expect(store.adjustHp).not.toHaveBeenCalled();
  });

  it("fails if the surprised toggle is offered after round 1", () => {
    expect(mountBlock(creature("goblin")).text()).toContain("✦?");
    store.round = 2;
    expect(mountBlock(creature("goblin")).text()).not.toContain("✦?");
  });

  it("fails if the Reaction chip is missing from a started fight, or shown before it starts", () => {
    expect(mountBlock(creature("goblin")).find("[data-testid=vitals-reaction]").exists()).toBe(true);
    store.started = false;
    expect(mountBlock(creature("goblin")).find("[data-testid=vitals-reaction]").exists()).toBe(false);
  });

  describe("death saves", () => {
    // Bug caught: pips on a monster, or on a hero who is up, offered a tally that means nothing; and pips that vanished
    // once the third was ticked (a stable or dead hero), so a mis-tick could not be taken back.
    it.each([
      ["a hero at 0 HP", hero({ hp: 0 }), true],
      ["a hero above 0 HP", hero({ hp: 4 }), false],
      ["a stable hero", hero({ hp: 0, death_saves: { successes: 3, failures: 0 } }), true],
      ["a dead hero", hero({ hp: 0, death_saves: { successes: 0, failures: 3 } }), true],
      ["a monster at 0 HP", creature("goblin", { hp: 0 }), false],
      ["a companion at 0 HP", creature("wolf", { type: "player", hp: 0 }), false],
    ])("shows the pips for %s: %s", (_name, c, shown) => {
      expect(mountBlock(c).find("[data-testid=death-saves]").exists()).toBe(shown);
    });

    // Bug caught: a tick wrote the wrong count, or one kind overwrote the other.
    it("fails if a tick writes anything but that pip's count with the other tally kept", async () => {
      const w = mountBlock(hero({ hp: 0, death_saves: { successes: 1, failures: 2 } }));
      await w.get("[data-testid=save-pip-3]").trigger("click");
      expect(store.setDeathSaves).toHaveBeenLastCalledWith("bram", 3, 2);
      await w.get("[data-testid=fail-pip-1]").trigger("click");
      expect(store.setDeathSaves).toHaveBeenLastCalledWith("bram", 1, 1);
    });

    // Bug caught: with no way to take one back, a mis-tap on the highest pip could not be undone.
    it("fails if ticking the highest ticked pip again does not lower the tally by one", async () => {
      const w = mountBlock(hero({ hp: 0, death_saves: { successes: 2, failures: 0 } }));
      await w.get("[data-testid=save-pip-2]").trigger("click");
      expect(store.setDeathSaves).toHaveBeenLastCalledWith("bram", 1, 0);
    });

    it("shows the combatant's tally, not a local one", () => {
      const w = mountBlock(hero({ hp: 0, death_saves: { successes: 2, failures: 1 } }));
      expect(w.get("[data-testid=save-pip-2]").attributes("aria-pressed")).toBe("true");
      expect(w.get("[data-testid=save-pip-3]").attributes("aria-pressed")).toBe("false");
      expect(w.get("[data-testid=fail-pip-1]").attributes("aria-pressed")).toBe("true");
      expect(w.get("[data-testid=fail-pip-2]").attributes("aria-pressed")).toBe("false");
    });
  });
});
