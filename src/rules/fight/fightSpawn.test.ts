import { describe, expect, it } from "vitest";
import { sortCombatantsByInitiative } from "../combatantSort.ts";
import { idClock, joinFight, spawnMadeUp } from "./fightSpawn.ts";
import { typicalForCr } from "./madeUpCreature.ts";
import { nextTurnIndex } from "../turnOrder.ts";
import { combatant, deepFreeze } from "./fightTestKit.ts";

// Who the pointer names, the way the runner reads it.
const acting = (f: { combatants: Parameters<typeof sortCombatantsByInitiative>[0]; activeIndex: number }) =>
  sortCombatantsByInitiative(f.combatants)[f.activeIndex]?.instance_id;

describe("joinFight", () => {
  // Order by initiative: ogre 20, bandit 10. The bandit is acting, so the pointer is 1.
  const running = deepFreeze({
    combatants: [combatant("ogre", { initiative: 20 }), combatant("bandit", { initiative: 10 })],
    activeIndex: 1,
    started: true,
    round: 1,
  });

  it("keeps the turn with the bandit when a goblin joins ahead of it (the newcomer taking the turn, and the bandit acting twice)", () => {
    // A goblin on 15 sorts between them: ogre 20, goblin 15, bandit 10. Position 1 is now the goblin.
    const joined = joinFight(running, [combatant("goblin", { initiative: 15 })]);
    expect(acting(joined)).toBe("bandit");
    expect(joined.activeIndex).toBe(2);
  });

  it("leaves the pointer alone when the newcomer sorts in after whoever is acting", () => {
    const joined = joinFight(running, [combatant("rat", { initiative: 3 })]);
    expect(joined.activeIndex).toBe(1);
    expect(acting(joined)).toBe("bandit");
  });

  // The ogre has had its turn and the bandit is having one, in a fight that has no turns on record yet.
  it("makes a newcomer above the actor wait for the next round, and one below act in this one, replaying nobody", () => {
    const joined = joinFight(running, [combatant("goblin", { initiative: 15 }), combatant("rat", { initiative: 3 })]);
    const sorted = sortCombatantsByInitiative(joined.combatants);
    const next = nextTurnIndex(sorted, joined.activeIndex, 1);
    expect(next && [sorted[next.sortedIndex].instance_id, next.wrapped]).toEqual(["rat", false]);
  });

  it("moves nothing in the lobby, where there is no turn yet and initiative is still being rolled", () => {
    const lobby = { ...running, started: false, activeIndex: 0 };
    expect(joinFight(lobby, [combatant("goblin", { initiative: 30 })]).activeIndex).toBe(0);
  });

  it("adds the newcomers to the roster without touching the one it was given", () => {
    const joined = joinFight(running, [combatant("goblin", { initiative: 15 })]);
    expect(joined.combatants.map((c) => c.instance_id)).toEqual(["ogre", "bandit", "goblin"]);
    expect(running.combatants).toHaveLength(2);
  });
});

describe("idClock", () => {
  it("gives different numbers for two readings in the same millisecond (two spawns of one monster sharing their ids)", () => {
    const now = idClock(() => 5000);
    expect([now(), now(), now()]).toEqual([5000, 5001, 5002]);
  });

  it("follows the real clock again once it has moved on", () => {
    let t = 5000;
    const now = idClock(() => t);
    now();
    now();
    t = 9000;
    expect(now()).toBe(9000);
  });
});

describe("spawnMadeUp (#1437)", () => {
  const draft = { name: "Thug", ...typicalForCr("2") };
  const sources = { monsters: [], npcs: [], now: () => 7, rollD20: () => 11 };

  // Bug: a bestiary id that names no row left on it, or a typed initiative overwritten by the automatic roll.
  it("fields numbered copies with their own block, no monster id, and the initiative the DM typed", () => {
    const spawned = spawnMadeUp(sources, true, draft, { factionId: "enemy", count: 2, initiative: 17 });
    expect(spawned.map((c) => [c.instance_id, c.name, c.initiative, c.monster_id, c.hp, c.ac])).toEqual([
      ["spawn-made-7-0", "Thug 1", 17, undefined, 45, "14"],
      ["spawn-made-7-1", "Thug 2", 17, undefined, 45, "14"],
    ]);
    expect(spawned.every((c) => c.stat_block?.challenge_rating === "2" && !("monster_id" in c))).toBe(true);
  });

  // Bug: no initiative typed leaving a creature that joins a running fight unrolled, or one rolled before the fight begins.
  it("rolls initiative only when the fight is running and none was typed", () => {
    expect(spawnMadeUp(sources, true, draft, { factionId: "enemy", count: 1 })[0].initiative).toBe(11);
    expect(spawnMadeUp(sources, false, draft, { factionId: "enemy", count: 1 })[0].initiative).toBeNull();
    // The form passes null for a blank box: that must not wipe the roll.
    expect(spawnMadeUp(sources, true, draft, { factionId: "enemy", count: 1, initiative: null })[0].initiative).toBe(11);
  });
});
