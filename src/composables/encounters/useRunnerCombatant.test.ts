// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, nextTick, ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";

const discover = vi.hoisted(() => vi.fn());
const usage = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: usage.count }));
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
  useConcentration: () => ({ concentrationAfterDamage: vi.fn() }),
}));
// The sheet AC with the conditions it is asked with: one more for each condition on the combatant.
vi.mock("@/composables/party/useArmorClass", () => ({ useArmorClass: () => ({ acFor: (_m: unknown, conditions: unknown[] = []) => 10 + conditions.length }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn() }) }));

import { useRunnerCombatant } from "./useRunnerCombatant";
import { RUNNER_PLAYBACK, useTurnPlayback, type TurnPlayback } from "./useTurnPlayback";

const monster = (instance_id: string, hp = 7): RunCombatant =>
  ({ instance_id, type: "monster", name: instance_id, hp, max_hp: hp, temp_hp: 0, conditions: [] }) as unknown as RunCombatant;

function setup(initial: RunCombatant, playback?: TurnPlayback) {
  const shown = ref(initial);
  const scope = effectScope();
  const app = createApp({});
  if (playback) app.provide(RUNNER_PLAYBACK, playback);
  const api = scope.run(() => app.runWithContext(() => useRunnerCombatant(() => shown.value)))!;
  return { api, shown, scope };
}

beforeEach(() => {
  vi.useFakeTimers();
  store.adjustHp.mockReset();
  usage.count.mockReset();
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

describe("useRunnerCombatant: a server-played turn's damage lands after its dice", () => {
  const turn = { turn: { instanceId: "ogre", optionId: "o", kind: "attack", summary: "s", reason: "r", picked: "rules" }, outcomes: [{ kind: "attack", attackerId: "ogre", targetId: "goblin", action: "Club", hit: true }], provokedPlayer: [], reactionOffered: null, reactionOfferId: null } as never;

  // Bug caught: the hit points dropping the moment the fight adopted the turn, ahead of the walk and the dice.
  it("shows the held hit points until it lands, and flashes at release rather than at adoption", async () => {
    const pb = useTurnPlayback();
    const { api, shown } = setup(monster("goblin", 7), pb);
    void pb.play(turn, [monster("goblin", 7)]);
    shown.value = monster("goblin", 3); // the fight adopted the damage
    await nextTick();
    expect(api.displayHp.value).toBe(7);
    expect(api.flashInfo.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3000);
    await nextTick();
    expect(api.displayHp.value).toBe(3);
    expect(api.flashInfo.value?.delta).toBe(-4);
  });

  // Bug caught: the DM's own tap landing on a stale number while a hold was up.
  it("lets go of the hold before the DM's own write", async () => {
    const pb = useTurnPlayback();
    const { api, shown } = setup(monster("goblin", 7), pb);
    void pb.play(turn, [monster("goblin", 7)]);
    shown.value = monster("goblin", 3);
    api.handleSetHp("5");
    expect(store.setHp).toHaveBeenCalledWith("goblin", 5);
    expect(api.flashInfo.value?.delta).toBe(2); // from the real 3, not the held 7
    expect(pb.stage.value).toBe("landed");
  });
});

describe("useRunnerCombatant usage counts (#1437 d1)", () => {
  // Bug caught: five +/- taps counted as five damage, or the tap run counted as the wrong kind.
  it("counts a run of taps once, as damage or heal by the sign it settles at", () => {
    const { api } = setup(monster("goblin"));
    api.handleAdjustHp(-1);
    api.handleAdjustHp(-1);
    vi.advanceTimersByTime(600);
    api.handleAdjustHp(2);
    vi.advanceTimersByTime(600);
    expect(usage.count.mock.calls).toEqual([["action", "damage"], ["action", "heal"]]);
  });

  it("counts a quick heal, and not one the dead refuse", () => {
    const { api } = setup(monster("goblin"));
    api.quickAmount.value = 4;
    api.quickHeal();
    expect(usage.count.mock.calls).toEqual([["action", "heal"]]);
    store.adjustHp.mockReturnValueOnce("healing-refused-dead");
    api.quickAmount.value = 4;
    api.quickHeal();
    expect(usage.count).toHaveBeenCalledTimes(1);
  });

  it("counts a quick damage once", async () => {
    const { api } = setup(monster("goblin"));
    api.quickAmount.value = 4;
    await api.quickDamage();
    expect(usage.count.mock.calls).toEqual([["action", "damage"]]);
  });
});
