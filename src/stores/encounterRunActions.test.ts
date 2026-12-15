import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
const usage = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: usage.count }));
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";

function monster(id: string, initiative: number): RunCombatant {
  return {
    instance_id: id,
    type: "monster",
    name: id,
    faction_id: "f",
    initiative,
    hp: 10,
    max_hp: 10,
    ac: "12",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    dex_mod: 0,
  };
}

describe("runner limited abilities", () => {
  beforeEach(() => setActivePinia(createPinia()));
  afterEach(() => vi.restoreAllMocks());

  it("useAction marks a spend and restoreAction clears it", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 10)];
    store.useAction("a", "Fire Breath", { recharge: { min: 5, max: 6 } });
    expect(store.combatants[0].action_uses?.["Fire Breath"].used).toBe(1);
    store.restoreAction("a", "Fire Breath");
    expect(store.combatants[0].action_uses?.["Fire Breath"].used).toBe(0);
  });

  it("surfaces the recharge roll of the combatant whose turn begins", () => {
    // Math.random 0.99 -> d6 of 6, inside Recharge 5-6.
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.useAction("b", "Fire Breath", { recharge: { min: 5, max: 6 } });
    store.nextTurn();
    expect(store.lastRechargeEvents).toEqual([{ instanceId: "b", action: "Fire Breath", roll: 6, recharged: true }]);
    expect(store.combatants.find((c) => c.instance_id === "b")?.action_uses?.["Fire Breath"].used).toBe(0);
  });

  it("clears the recharge lines on a turn that rolls none", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.01);
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.useAction("b", "Fire Breath", { recharge: { min: 5, max: 6 } });
    store.nextTurn();
    expect(store.lastRechargeEvents).toEqual([{ instanceId: "b", action: "Fire Breath", roll: 1, recharged: false }]);
    store.nextTurn();
    expect(store.lastRechargeEvents).toEqual([]);
  });

  it("keeps the recharge lines through commands that are not a turn change", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.useAction("b", "Fire Breath", { recharge: { min: 5, max: 6 } });
    store.nextTurn();
    expect(store.lastRechargeEvents).toHaveLength(1);
    store.adjustHp("a", -2);
    expect(store.lastRechargeEvents).toHaveLength(1);
  });

  it("restoreAction drops that instance's recharge line for the action", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.01);
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.useAction("b", "Fire Breath", { recharge: { min: 5, max: 6 } });
    store.nextTurn();
    expect(store.lastRechargeEvents).toHaveLength(1);
    store.restoreAction("b", "Fire Breath");
    expect(store.lastRechargeEvents).toEqual([]);
  });
});

describe("stat blocks written mid-fight", () => {
  beforeEach(() => setActivePinia(createPinia()));

  const sb = (hp: string, ac: number) => ({
    armor_class: ac, hit_points: hp, speed: "30 ft.", str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
    challenge_rating: "1", defenses: { resistances: [], immunities: [], vulnerabilities: [], condition_immunities: [] },
  });

  it("a stat-less NPC and a blank monster each take their own source's numbers", () => {
    const store = useEncounterRunStore();
    store.availableNpcs = [{ id: "n1", name: "Guard", stat_block: null }] as unknown as typeof store.availableNpcs;
    store.availableMonsters = [{ id: "m1", name: "Thing", size: "medium", stat_block: sb("", 10) }] as unknown as typeof store.availableMonsters;
    store.addNpc("n1", "enemy", 1);
    store.addMonster("m1", "enemy", 1);

    store.availableNpcs = [{ id: "n1", name: "Guard", stat_block: sb("2d8", 16) }] as unknown as typeof store.availableNpcs;
    store.availableMonsters = [{ id: "m1", name: "Thing", size: "medium", stat_block: sb("4d10", 13) }] as unknown as typeof store.availableMonsters;
    store.adoptStatBlocks();

    const guard = store.combatants.find((c) => c.npc_id === "n1");
    const thing = store.combatants.find((c) => c.monster_id === "m1");
    expect([guard?.max_hp, guard?.ac]).toEqual([9, "16"]); // 2d8 averages 9
    expect([thing?.max_hp, thing?.ac]).toEqual([22, "13"]); // 4d10 averages 22
  });
});

describe("runner sizes (#1125 decision 13)", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("setSizeOverride resizes a combatant and null puts it back", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...monster("a", 10), size: "medium" }];
    store.setSizeOverride("a", "huge");
    expect(store.combatants[0].size_override).toBe("huge");
    store.setSizeOverride("a", null);
    expect(store.combatants[0].size_override).toBeNull();
  });

  it("enterWildshape gives the form the beast's size from the monster the runner holds when the caller left it out", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...monster("p", 10), type: "player", party_member_id: "pm" }];
    store.availableMonsters = [{ id: "bear", size: "large" } as Monster];
    store.enterWildshape("p", { monster_id: "bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10 }, 1);
    expect(store.combatants[0].wildshape?.beast_size).toBe("large");
  });

  it("enterWildshape keeps a size the caller already set", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...monster("p", 10), type: "player", party_member_id: "pm" }];
    store.availableMonsters = [{ id: "bear", size: "large" } as Monster];
    store.enterWildshape("p", { monster_id: "bear", beast_name: "Brown Bear", beast_image_url: null, beast_hp: 34, beast_max_hp: 34, beast_ac: "11", beast_dex: 10, beast_size: "huge" }, 1);
    expect(store.combatants[0].wildshape?.beast_size).toBe("huge");
  });
});

describe("creatures made up or saved mid-fight (#1437)", () => {
  beforeEach(() => setActivePinia(createPinia()));

  const draft = { name: "Thug", cr: "2", ac: 14, hp: 45, attack: { name: "Attack", kind: "melee" as const, toHit: 4, damage: "2d8+3", damageType: "slashing" as const } };

  function running() {
    const store = useEncounterRunStore();
    store.combatants = [monster("ogre", 20), monster("bandit", 10)];
    store.started = true;
    store.round = 1;
    store.activeIndex = 1;
    return store;
  }

  // Bug: the newcomer pushed onto the roster without the join path, so the turn passes to it.
  it("does not give the turn to a made-up creature that joins above whoever is acting", () => {
    const store = running();
    store.addMadeUp(draft, "enemy", 1, 15);
    expect(store.sortedCombatants.map((c) => c.name)).toEqual(["ogre", "Thug", "bandit"]);
    expect(store.sortedCombatants[store.activeIndex].name).toBe("bandit");
  });

  // Bug: the just-saved row looked up in the store's list, which does not hold it yet, so nothing joins.
  it("adds a saved monster the runner does not hold yet, at the typed initiative", () => {
    const store = running();
    const saved = { id: "new-row", name: "Keeper", size: "medium", stat_block: { armor_class: 12, hit_points: "20", dex: 10 } } as unknown as Monster;
    store.addSavedMonster(saved, "enemy", 1, 15);
    const joined = store.combatants.find((c) => c.monster_id === "new-row");
    expect([joined?.name, joined?.initiative, joined?.max_hp]).toEqual(["Keeper", 15, 20]);
    expect(store.sortedCombatants[store.activeIndex].name).toBe("bandit");
  });
});

describe("runner remove combatant and death saves", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("removing the acting creature passes the turn on and keeps the others in order", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 20), monster("b", 15), monster("c", 5)];
    store.started = true;
    store.round = 1;
    store.activeIndex = 0;
    store.removeCombatant("a");
    expect(store.combatants.map((c) => c.instance_id)).toEqual(["b", "c"]);
    expect(store.activeCombatant?.instance_id).toBe("b");
  });

  it("setDeathSaves records the tally on a downed creature and clamps it to 0..3", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...monster("a", 10), hp: 0, type: "player", party_member_id: "pm-a" }];
    store.setDeathSaves("a", 2, 9);
    expect(store.combatants[0].death_saves).toEqual({ successes: 2, failures: 3 });
  });

  it("setDeathSaves leaves a monster at 0 HP alone", () => {
    const store = useEncounterRunStore();
    store.combatants = [{ ...monster("a", 10), hp: 0 }];
    store.setDeathSaves("a", 2, 1);
    expect(store.combatants[0].death_saves).toEqual({ successes: 0, failures: 0 });
  });

  it("setDeathSaves leaves a creature above 0 HP alone", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 10)];
    store.setDeathSaves("a", 2, 1);
    expect(store.combatants[0].death_saves).toEqual({ successes: 0, failures: 0 });
  });
});

describe("runner usage counting (#1437 d1)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    usage.count.mockClear();
  });

  // Bug caught: the store counted every adjustHp, so a group heal, an automatic hit and the AI table's solo host all read as the DM's own.
  it("counts nothing for adjustHp or nextTurn: the callers that are a person's own count", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 10), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.adjustHp("a", -2);
    store.adjustHp("a", 1);
    store.nextTurn();
    expect(usage.count).not.toHaveBeenCalled();
  });

  it("counts a turn a person passes once, when the turn moved", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", 10), monster("b", 5)];
    store.started = true;
    store.round = 1;
    store.passTurn();
    expect(usage.count.mock.calls).toEqual([["action", "turn_taken"]]);
  });

  // Bug caught: a press that moved no turn counted as a turn taken.
  it("counts nothing when the press moved no turn", () => {
    const store = useEncounterRunStore();
    store.combatants = [];
    store.started = true;
    store.passTurn();
    expect(usage.count).not.toHaveBeenCalled();
  });
});
