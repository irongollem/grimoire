import { describe, it, expect } from "vitest";
import { findFirstActiveIndex, nextTurnIndex, recordTurns } from "@/rules/turnOrder";
import type { RunCombatant } from "@/types/encounter.types";

function c(partial: Partial<RunCombatant> & Pick<RunCombatant, "instance_id">): RunCombatant {
  return {
    type: "monster",
    name: "x",
    faction_id: "f",
    initiative: null,
    hp: 1,
    max_hp: 1,
    ac: "10",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    dex_mod: 0,
    ...partial,
  } as RunCombatant;
}

describe("findFirstActiveIndex", () => {
  it("finds the first combatant with hp > 0", () => {
    expect(findFirstActiveIndex([{ hp: 0, type: "monster" }, { hp: 5, type: "monster" }])).toBe(1);
  });

  it("treats a dying party member as active even at 0 hp", () => {
    expect(findFirstActiveIndex([{ hp: 0, type: "player", party_member_id: "pm" }, { hp: 5, type: "monster" }])).toBe(0);
  });

  // PHB 2014 ch. 9 "Death Saving Throws": three failures is death, and the dead take no turns.
  it("skips a party member with three failed death saves, who is dead", () => {
    const dead = { hp: 0, type: "player" as const, party_member_id: "pm", death_saves: { successes: 0, failures: 3 } };
    expect(findFirstActiveIndex([dead, { hp: 5, type: "monster" }])).toBe(1);
  });

  // App convention: a companion has no death saves, so at 0 hp it drops like a monster.
  it("skips a companion at 0 hp, which has no death saves", () => {
    expect(findFirstActiveIndex([{ hp: 0, type: "player" }, { hp: 5, type: "monster" }])).toBe(1);
  });

  it("returns 0 when nobody is alive", () => {
    expect(findFirstActiveIndex([{ hp: 0, type: "monster" }, { hp: 0, type: "monster" }])).toBe(0);
  });
});

describe("nextTurnIndex", () => {
  const order = (hps: number[], acted: (number | undefined)[] = []) =>
    hps.map((hp, i) => c({ instance_id: "abcd"[i], hp, acted_round: acted[i] }));

  it("goes to the highest in the order still waiting, above the actor too", () => {
    expect(nextTurnIndex(order([5, 5, 5], [undefined, 2, 1]), 1, 2)).toEqual({ sortedIndex: 0, wrapped: false });
  });

  it("opens a new round at the top once everyone has had a turn", () => {
    expect(nextTurnIndex(order([5, 5, 5], [2, 2, 2]), 1, 2)).toEqual({ sortedIndex: 0, wrapped: true });
  });

  it("skips dead monsters but not down players", () => {
    const withDowned = [
      c({ instance_id: "a", hp: 0, type: "player" }),
      c({ instance_id: "b", hp: 0, type: "monster" }),
      c({ instance_id: "d", hp: 5, type: "monster" }),
    ];
    expect(nextTurnIndex(withDowned, 0, 1)).toEqual({ sortedIndex: 2, wrapped: false });
  });

  it("returns null when nobody is alive to act", () => {
    expect(nextTurnIndex(order([0, 0]), 0, 1)).toBeNull();
  });

  // Order [a, b, c, d]; b is acting and just died (a monster at 0 hp), in a fight begun before turns were recorded.
  it("goes to the creature after a dead actor, not to the top of the round", () => {
    expect(nextTurnIndex(order([5, 0, 5, 5]), 1, 1)).toEqual({ sortedIndex: 2, wrapped: false });
    expect(nextTurnIndex(order([5, 5, 5, 0]), 3, 1)).toEqual({ sortedIndex: 0, wrapped: true });
  });

  // PHB 2014 ch. 9 "Death Saving Throws".
  it("never hands a dead party member the turn", () => {
    const dead = c({ instance_id: "b", hp: 0, type: "player", party_member_id: "pm", death_saves: { successes: 0, failures: 3 } });
    expect(nextTurnIndex([c({ instance_id: "a", hp: 5 }), dead, c({ instance_id: "c", hp: 5 })], 0, 1)).toEqual({ sortedIndex: 2, wrapped: false });
  });
});

describe("recordTurns", () => {
  it("leaves a fight that already tracks its turns alone", () => {
    const list = [c({ instance_id: "a", hp: 5, initiative: 20 }), c({ instance_id: "b", hp: 5, initiative: 10, acted_round: 3 })];
    expect(recordTurns(list, 1, 3)).toBe(list);
  });
});
