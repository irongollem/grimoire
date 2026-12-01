// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

const discover = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({
  adjustHp: vi.fn(),
  setHp: vi.fn(),
  setMaxHp: vi.fn(),
  factions: [],
  cycleRevealState: vi.fn(),
  sortedCombatants: [] as unknown[],
  availableMonsters: [] as unknown[],
}));

vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => store }));
vi.mock("@/composables/party/useParty", async () => {
  const { ref: r } = await import("vue");
  return { useParty: () => ({ data: r([{ id: "pm", wildshape_state: null }]) }) };
});
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({ useAutoDiscoverMonsters: () => ({ mutateAsync: discover }) }));
vi.mock("@/composables/party/useConcentration", () => ({
  useConcentration: () => ({ rollConcentrationSave: vi.fn(), endConcentration: vi.fn() }),
}));
// The sheet AC with the conditions it is asked with: one more for each condition on the combatant.
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: (_m: unknown, conditions: unknown[] = []) => 10 + conditions.length }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({}) }));

import { useRunnerCombatant } from "./useRunnerCombatant";

const monster = (instance_id: string, hp = 7): RunCombatant =>
  ({ instance_id, type: "monster", name: instance_id, hp, max_hp: hp, temp_hp: 0, conditions: [] }) as unknown as RunCombatant;

function setup(initial: RunCombatant) {
  const shown = ref(initial);
  const scope = effectScope();
  const api = scope.run(() => useRunnerCombatant(() => shown.value))!;
  return { api, shown, scope };
}

beforeEach(() => {
  vi.useFakeTimers();
  store.adjustHp.mockReset();
  store.setHp.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("useRunnerCombatant: one phone sheet serves every combatant", () => {
  it("lands +/- taps on the combatant they were made on when the sheet switches before the debounce fires", async () => {
    const { api, shown } = setup(monster("goblin"));
    api.handleAdjustHp(-1);
    api.handleAdjustHp(-1);
    api.handleAdjustHp(-1);
    shown.value = monster("orc");
    await nextTick();
    vi.advanceTimersByTime(600);
    expect(store.adjustHp.mock.calls).toEqual([["goblin", -3]]);
  });

  it("does not open the next combatant with the amount typed for the last one", async () => {
    const { api, shown } = setup(monster("goblin"));
    api.quickAmount.value = 8;
    api.quickCritical.value = true;
    shown.value = monster("orc");
    await nextTick();
    expect(api.quickAmount.value).toBe(null);
    expect(api.quickCritical.value).toBe(false);
  });

  it("still writes the taps when the sheet goes away before the debounce fires", () => {
    const { api, scope } = setup(monster("goblin"));
    api.handleAdjustHp(-2);
    scope.stop();
    expect(store.adjustHp.mock.calls).toEqual([["goblin", -2]]);
  });
});

describe("useRunnerCombatant: the HP field", () => {
  it("leaves HP alone when the field is cleared and blurred (it set the monster to 0 and killed it)", () => {
    const { api } = setup(monster("goblin"));
    api.handleSetHp("");
    expect(store.setHp).not.toHaveBeenCalled();
  });

  it("still accepts a typed 0", () => {
    const { api } = setup(monster("goblin"));
    api.handleSetHp("0");
    expect(store.setHp).toHaveBeenCalledWith("goblin", 0);
  });
});

describe("useRunnerCombatant displayAc", () => {
  // Bug caught: a party member's AC shown without the combatant's own conditions (a Shield of Faith put on it in the fight).
  it("shows a party member's sheet AC worked out with the combatant's conditions", () => {
    const pc = { instance_id: "p", type: "player", party_member_id: "pm", ac: "12", conditions: [{ name: "Shield of Faith" }] } as unknown as RunCombatant;
    expect(setup(pc).api.displayAc.value).toBe("11");
  });
});

describe("useRunnerCombatant displayAc with a boon on a printed AC", () => {
  const boon = { name: "Shield of Faith", grants: { ac: 2 } };
  // Bug caught: a monster's (or a Wild Shape form's) printed AC showed without the +2 its attacks are rolled against.
  it("shows the AC attacks use when a boon applies to a printed AC", () => {
    const goblin = { ...monster("goblin"), ac: "15 (leather armor)", conditions: [boon] } as unknown as RunCombatant;
    expect(setup(goblin).api.displayAc.value).toBe("17");
  });

  it("keeps the printed text when no boon applies", () => {
    const goblin = { ...monster("goblin"), ac: "15 (leather armor)" } as unknown as RunCombatant;
    expect(setup(goblin).api.displayAc.value).toBe("15 (leather armor)");
  });
});

describe("useRunnerCombatant: revealing a monster", () => {
  // Bug caught: discovery was skipped while the party had no active members, though the 'party' audience also
  // covers a character who joins later.
  it("discovers a revealed monster for the whole party even when no member is active yet", async () => {
    const revealed = { ...monster("goblin"), monster_id: "m1", reveal_state: "revealed" };
    store.sortedCombatants = [revealed];
    store.availableMonsters = [{ id: "m1" }];
    discover.mockClear();
    const { api } = setup(revealed as unknown as RunCombatant);
    await api.handleCycleReveal();
    expect(discover).toHaveBeenCalledWith({ monsters: [{ id: "m1" }], audience: { audience: "party", audience_members: [] } });
  });
});
