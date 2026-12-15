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

import CombatantRevealButton from "./CombatantRevealButton.vue";

describe("CombatantRevealButton", () => {
  // A player has no hidden state: a reveal button on a party member would let the DM hide a PC from the table.
  it("is there for monsters only", () => {
    expect(mount(CombatantRevealButton, { props: { combatant: monster("g") } }).find("button").exists()).toBe(true);
    const pc = monster("p", { type: "player" });
    expect(mount(CombatantRevealButton, { props: { combatant: pc } }).find("button").exists()).toBe(false);
  });

  it("cycles the reveal state without bubbling the click to the card", async () => {
    const parentClick = vi.fn();
    const w = mount({
      components: { CombatantRevealButton },
      setup: () => ({ c: monster("g"), parentClick }),
      template: "<div @click='parentClick'><CombatantRevealButton :combatant='c' /></div>",
    });
    await w.get("button").trigger("click");
    expect(store.cycleRevealState).toHaveBeenCalledWith("g");
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("tells the next state in its label", () => {
    const hidden = mount(CombatantRevealButton, { props: { combatant: monster("g", { reveal_state: "hidden" }) } });
    const shown = mount(CombatantRevealButton, { props: { combatant: monster("g", { reveal_state: "revealed" }) } });
    expect(hidden.get("button").attributes("aria-label")).toContain("Click to show");
    expect(shown.get("button").attributes("aria-label")).toContain("Click to hide");
  });
});
