import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

function combatant(id: string, over: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id,
    type: "player",
    name: id,
    faction_id: "f",
    initiative: null,
    hp: 10,
    max_hp: 10,
    ac: "12",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    party_member_id: `pm-${id}`,
    dex_mod: 0,
    ...over,
  };
}

const monster = (id: string, over: Partial<RunCombatant> = {}) =>
  combatant(id, { type: "monster", party_member_id: undefined, ...over });

describe("runner initiative", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("keeps the table's settings when a fight is reset", () => {
    // #1149: the runner sets these once on mount, and the run surface resets the store after the
    // runner may already be mounted, which switched Random Initiative off and the edition back to 2014.
    const store = useEncounterRunStore();
    store.setRuleset("2024");
    store.setRandomizeInitiativeEachRound(true);
    store.reset();
    expect(store.ruleset).toBe("2024");
    expect(store.randomizeInitiativeEachRound).toBe(true);
  });

  const party = () => [
    combatant("a", { initiative: 18 }),
    combatant("b"),
    monster("m"),
    combatant("c", { party_member_id: undefined, companion_id: "comp-1" }),
  ];

  // Bug caught: rolling for a hero whose player will, leaving blank one nobody can roll for, or skipping monsters and
  // companions; the AI table's bare call leaving a hero blank.
  it.each([
    ["that hero's player rolling", { leaveFor: new Set(["pm-b"]) }, [18, null, 7, 7]],
    ["only another hero's player rolling", { leaveFor: new Set(["pm-a"]) }, [18, 7, 7, 7]],
    ["no option", undefined, [18, 7, 7, 7]],
  ])("starting combat with %s fills only those blanks and moves to round 1", async (_name, options, expected) => {
    const store = useEncounterRunStore();
    store.setInitiativeRoller(async () => 7);
    store.combatants = party();
    store.round = 0;

    await store.startCombat(options);

    const byId = new Map(store.combatants.map((c) => [c.instance_id, c.initiative]));
    expect(["a", "b", "m", "c"].map((id) => byId.get(id))).toEqual(expected);
    expect(store.started).toBe(true);
    expect(store.round).toBe(1);
  });

  it("cancelling a prompt leaves the rest blank and still starts", async () => {
    const store = useEncounterRunStore();
    let calls = 0;
    store.setInitiativeRoller(async () => (++calls === 1 ? 12 : null));
    store.combatants = [combatant("a"), combatant("b"), combatant("c")];

    await store.startCombat();

    expect(calls).toBe(2);
    expect(store.combatants.map((c) => c.initiative)).toEqual([12, null, null]);
    expect(store.started).toBe(true);
  });

  // Bug caught: a prompt answered after another fight was opened starting that one.
  it("does not start the fight that took over the store while a prompt was open", async () => {
    const store = useEncounterRunStore();
    store.encounterId = "one";
    store.setInitiativeRoller(async () => {
      store.encounterId = "two";
      return 9;
    });
    store.combatants = [combatant("a"), combatant("b")];

    await store.startCombat();

    expect(store.started).toBe(false);
    expect(store.combatants.map((c) => c.initiative)).toEqual([null, null]);
  });

  it("a second roll request while one is open does nothing, so a prompt is never asked twice", async () => {
    const store = useEncounterRunStore();
    let answer: (v: number | null) => void = () => {};
    const roller = vi.fn(() => new Promise<number | null>((resolve) => { answer = resolve; }));
    store.setInitiativeRoller(roller);
    store.combatants = [combatant("a"), combatant("b")];

    const first = store.rollInitiative("a");
    await store.rollInitiative("b");
    expect(roller).toHaveBeenCalledTimes(1);
    answer(9);
    await first;
    expect(store.combatants.map((c) => c.initiative)).toEqual([9, null]);
  });

  it("a cancelled per-row roll keeps the value the row already had", async () => {
    const store = useEncounterRunStore();
    store.setInitiativeRoller(async () => null);
    store.combatants = [combatant("a", { initiative: 14 })];
    await store.rollInitiative("a");
    expect(store.combatants[0]!.initiative).toBe(14);
  });

  it("a per-row roll replaces an existing value, unlike rolling for everyone", async () => {
    const store = useEncounterRunStore();
    store.setInitiativeRoller(async () => 5);
    store.combatants = [combatant("a", { initiative: 14 })];
    await store.rollInitiative("a");
    expect(store.combatants[0]!.initiative).toBe(5);
  });

  it("starting combat that is already under way asks nobody to roll", async () => {
    const store = useEncounterRunStore();
    const roller = vi.fn(async () => 3);
    store.setInitiativeRoller(roller);
    store.combatants = [combatant("a", { initiative: 15 }), monster("late")];
    store.started = true;
    store.round = 2;
    await store.startCombat();
    expect(roller).not.toHaveBeenCalled();
  });

  it("marks equal totals as tied and leaves blanks out", () => {
    const store = useEncounterRunStore();
    store.combatants = [
      combatant("a", { initiative: 13 }),
      monster("m", { initiative: 13 }),
      combatant("b", { initiative: 9 }),
      combatant("c"),
      monster("n"),
    ];
    expect([...store.tiedInstanceIds].sort()).toEqual(["a", "m"]);
  });
});

describe("runner turn reducer wiring", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("lists the conditions that ended on a turn change, and only those, each turn", () => {
    const store = useEncounterRunStore();
    // Prone from "a" for one round: it ends when "a"'s next turn begins.
    const prone = { name: "Prone", source: { id: "a" }, ends: { kind: "rounds" as const, remaining: 1 } };
    store.combatants = [monster("a", { initiative: 20 }), monster("b", { initiative: 5, conditions: [prone] })];
    store.started = true;
    store.round = 1;
    store.nextTurn(); // b's turn
    expect(store.lastConditionEvents).toEqual([]);
    store.nextTurn(); // round 2, a's turn: Prone lapses
    expect(store.lastConditionEvents.map((e) => [e.instanceId, e.name])).toEqual([["b", "Prone"]]);
    store.nextTurn(); // nothing ends: the old line is replaced, not kept
    expect(store.lastConditionEvents).toEqual([]);
  });

  it("nextTurn fires an auto event on the new turn and clears surprise at turn end", () => {
    const store = useEncounterRunStore();
    store.combatants = [monster("a", { initiative: 20, surprised: true }), monster("b", { initiative: 5 })];
    store.started = true;
    store.round = 1;
    store.events = [
      {
        id: "e1",
        name: "Round two",
        trigger: { type: "round_start", round: 2 },
        fire_once: true,
        actions: [{ type: "broadcast_message", message: "Round two!" }],
      } as unknown as (typeof store.events)[number],
    ];
    store.nextTurn();
    expect(store.combatants.find((c) => c.instance_id === "a")?.surprised).toBe(false);
    expect(store.activeIndex).toBe(1);
    store.nextTurn();
    expect(store.round).toBe(2);
    expect(store.eventsFired).toContain("e1");
  });
});
