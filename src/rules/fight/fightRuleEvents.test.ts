/**
 * The three optional rules that wait for the DM like an event: Massive Damage, Morale, Lingering Injuries (#911 wave 10b).
 * Every test runs a real command through `applyFightCommand` and reads the waiting list.
 */
import { describe, expect, it } from "vitest";
import type { Monster } from "@/types/monster.types";
import { NO_TABLE_RULES, type TableRules } from "@/systems/dnd5e/optionalRules/tableRules";
import { applyFightCommand, type FightCommand } from "./fightCommands.ts";
import type { FightState } from "./fightState.ts";
import { applyPendingCommand } from "./fightPending.ts";
import { combatant, deepFreeze, deps, fight, GOBLIN, pc } from "./fightTestKit.ts";

const on = (...keys: (keyof TableRules)[]): TableRules => ({ ...NO_TABLE_RULES, ...Object.fromEntries(keys.map((k) => [k, true])) });
const hit = (instanceId: string, damage: number, critical?: boolean): FightCommand => ({ type: "adjust_hp", instanceId, delta: -damage, ...(critical ? { critical } : {}) });
const run = (state: FightState, command: FightCommand, d = deps()) => applyFightCommand(deepFreeze(state), command, d).state;
const monsterOf = (id: string, type: string, int: number, over: Record<string, unknown> = {}) =>
  ({ ...GOBLIN, id, monster_type: type, stat_block: { ...GOBLIN.stat_block, int, ...over } }) as unknown as Monster;

describe("massive damage", () => {
  const table = (rules: TableRules, hp = 30) => fight([pc("nessa", { faction_id: "players", hp, max_hp: 30 }), combatant("orc", { faction_id: "enemy" })], [], { rules });

  // Bug caught: the rule firing with the switch off.
  it("asks nothing when the rule is off", () => {
    expect(run(table(NO_TABLE_RULES), hit("nessa", 20)).pendingEvents).toEqual([]);
  });

  // Half of 30 is 15. Bug caught: a boundary read as "more than half", or the card carrying the wrong save, text or audience.
  it("asks a Constitution save of 15 for a hit of exactly half, shown for a character", () => {
    const [card, ...rest] = run(table(on("massive_damage")), hit("nessa", 15)).pendingEvents;
    expect(rest).toEqual([]);
    expect(card).toMatchObject({
      id: "rule:massive:nessa:0", label: "Massive damage: nessa", shown: true, instance_ids: ["nessa"], save: { ability: "con", dc: 15 }, asked: false, results: {},
      effects: [{ kind: "note", text: "System Shock: roll a d10 on the System Shock table" }],
    });
  });

  it("asks nothing for a hit just under half", () => {
    expect(run(table(on("massive_damage")), hit("nessa", 14)).pendingEvents).toEqual([]);
  });

  // Bug caught: judging each part of a hit alone. The resolution sends one adjust_hp with the sum, so two small hits do not add up.
  it("judges one hit as one source, and two separate small hits are not one", () => {
    const once = run(table(on("massive_damage")), hit("nessa", 16));
    expect(once.pendingEvents).toHaveLength(1);
    const twice = run(run(table(on("massive_damage")), hit("nessa", 8)), hit("nessa", 8));
    expect(twice.pendingEvents).toEqual([]);
  });

  // Bug caught: asking for System Shock from a creature the hit already dropped to 0.
  it("asks nothing when the hit drops it to 0", () => {
    expect(run(table(on("massive_damage"), 10), hit("nessa", 25)).pendingEvents).toEqual([]);
  });

  it("is hidden from the players for a monster, and a second massive hit is a second card", () => {
    const state = fight([combatant("orc", { faction_id: "enemy", hp: 40, max_hp: 40 })], [], { rules: on("massive_damage") });
    const first = run(state, hit("orc", 20));
    expect(first.pendingEvents[0]).toMatchObject({ id: "rule:massive:orc:0", shown: false });
    expect(run(first, hit("orc", 10)).pendingEvents.map((p) => p.id)).toEqual(["rule:massive:orc:0"]);
    const again = run({ ...first, combatants: first.combatants.map((c) => ({ ...c, hp: 25 })) }, hit("orc", 20));
    expect(again.pendingEvents.map((p) => p.id)).toEqual(["rule:massive:orc:0", "rule:massive:orc:1"]);
  });

  // Bug caught: healing, or a fight not yet started, raising a card.
  it("asks nothing for healing, or before combat has started", () => {
    expect(run(table(on("massive_damage"), 5), { type: "adjust_hp", instanceId: "nessa", delta: 25 }).pendingEvents).toEqual([]);
    expect(run({ ...table(on("massive_damage")), started: false }, hit("nessa", 20)).pendingEvents).toEqual([]);
  });

  // Bug caught: Skip or Apply working differently for a rule's card than for an event's.
  it("is applied or skipped as any waiting event", () => {
    const waiting = run(table(on("massive_damage")), hit("nessa", 15));
    const skipped = applyPendingCommand(waiting, { type: "skip_event", id: "rule:massive:nessa:0" });
    expect(skipped.pendingEvents).toEqual([]);
    const applied = applyPendingCommand(waiting, { type: "apply_event", id: "rule:massive:nessa:0", instanceIds: ["nessa"] });
    expect(applied.combatants.find((c) => c.instance_id === "nessa")?.fight_effects).toEqual([
      { id: "rule:massive:nessa:0", label: "Massive damage: nessa", shown: true, effects: [{ kind: "note", text: "System Shock: roll a d10 on the System Shock table" }] },
    ]);
  });
});

describe("morale", () => {
  const side = () => [pc("nessa", { faction_id: "players" }), combatant("g1", { faction_id: "enemy", hp: 10, max_hp: 10, monster_id: "m-goblin" }), combatant("g2", { faction_id: "enemy", monster_id: "m-goblin" }), combatant("g3", { faction_id: "enemy", monster_id: "m-goblin" })];
  const table = (rules = on("morale"), crowd = side()) => fight(crowd, [], { rules });
  const goblins = deps({ monsters: [monsterOf("m-goblin", "humanoid", 10)] });

  it("asks nothing when the rule is off", () => {
    expect(run(table(NO_TABLE_RULES), hit("g1", 6), goblins).pendingEvents).toEqual([]);
  });

  // 10 hit points: 5 is exactly half (not below), 4 is below. Bug caught: "at or below half" asking one hit too early.
  it("asks when a creature first drops below half, a Wisdom save of 10, and not at exactly half", () => {
    expect(run(table(), hit("g1", 5), goblins).pendingEvents).toEqual([]);
    const state = run(table(), hit("g1", 6), goblins);
    expect(state.pendingEvents).toHaveLength(1);
    expect(state.pendingEvents[0]).toMatchObject({
      id: "rule:morale:half:g1", label: "Morale: g1", shown: false, instance_ids: ["g1"], save: { ability: "wis", dc: 10 },
      effects: [{ kind: "note", text: "Breaks: it flees, surrenders or is frightened, as you decide" }],
    });
    expect(state.eventsFired).toContain("rule:morale:half:g1");
  });

  // Bug caught: a creature asked again every hit below half, or again after its card was skipped.
  it("asks a creature once for dropping below half, even after Skip, and not when healed and hurt again", () => {
    let state = run(table(), hit("g1", 6), goblins);
    state = applyPendingCommand(state, { type: "skip_event", id: "rule:morale:half:g1" });
    state = run(state, hit("g1", 1), goblins);
    expect(state.pendingEvents).toEqual([]);
    state = run(run(state, { type: "adjust_hp", instanceId: "g1", delta: 9 }, goblins), hit("g1", 8), goblins);
    expect(state.pendingEvents).toEqual([]);
  });

  // Bug caught: one card per friend (five cards for one death) or a friend asked every time another falls.
  it("asks every living friend in ONE card when an ally is slain, and each friend once", () => {
    const first = run(table(), hit("g1", 10), goblins);
    expect(first.pendingEvents).toHaveLength(1);
    expect(first.pendingEvents[0]).toMatchObject({ id: "rule:morale:ally:g1", label: "Morale: an ally has fallen", instance_ids: ["g2", "g3"], save: { ability: "wis", dc: 10 } });
    const second = run(first, hit("g2", 10), goblins);
    expect(second.pendingEvents).toHaveLength(1);
  });

  // Bug caught: a friend who is not on the fallen one's side (the party, a bystander) asked about a goblin's death.
  it("asks only the fallen one's own side, and never the party or the players' allies", () => {
    const crowd = [...side(), combatant("guide", { faction_id: "ally" }), combatant("cat", { faction_id: "neutral" })];
    const state = run(table(on("morale"), crowd), hit("g1", 10), goblins);
    expect(state.pendingEvents[0].instance_ids).toEqual(["g2", "g3"]);
    expect(run(table(on("morale"), crowd), hit("nessa", 10), goblins).pendingEvents).toEqual([]);
  });

  // Bug caught: the rule asking a skeleton, a golem, a mindless ooze or a creature that cannot be frightened to flee.
  it("leaves out the undead, constructs, the mindless and the creatures immune to Frightened", () => {
    const sources = deps({
      monsters: [
        monsterOf("m-goblin", "humanoid", 10),
        monsterOf("m-skel", "undead", 6),
        monsterOf("m-golem", "construct", 3),
        monsterOf("m-rat", "beast", 3),
        monsterOf("m-brave", "humanoid", 12, { defenses: { resistances: [], immunities: [], vulnerabilities: [], condition_immunities: ["Frightened"] } }),
      ],
    });
    const crowd = [
      combatant("dead", { faction_id: "enemy", hp: 10, max_hp: 10, monster_id: "m-goblin" }),
      ...["skel", "golem", "rat", "brave"].map((k) => combatant(k, { faction_id: "enemy", monster_id: `m-${k}` })),
    ];
    const state = run(table(on("morale"), crowd), hit("dead", 10), sources);
    expect(state.pendingEvents).toEqual([]);
    for (const k of ["skel", "golem", "rat", "brave"]) {
      expect(run(table(on("morale"), crowd), hit(k, 6), sources).pendingEvents).toEqual([]);
    }
  });

  // Bug caught: a creature whose stat block the fight cannot read being silently exempt.
  it("asks a creature the fight has no stat block for", () => {
    const crowd = [combatant("npc", { faction_id: "enemy", hp: 10, max_hp: 10 })];
    expect(run(table(on("morale"), crowd), hit("npc", 6)).pendingEvents).toHaveLength(1);
  });

  // Bug caught: a DM's "fights to the death" ignored, so the card asks about a creature the AI will not break either.
  it("leaves out a creature whose own morale says it never yields", () => {
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is the stat block's own morale field, not a promise
    const stubborn = monsterOf("m-goblin", "humanoid", 10, { tactics: { morale: { breaksAt: 0, then: "fight_on" } } });
    expect(run(table(), hit("g1", 6), deps({ monsters: [stubborn] })).pendingEvents).toEqual([]);
  });

  it("never asks a player character, however hurt", () => {
    expect(run(table(), hit("nessa", 8), goblins).pendingEvents).toEqual([]);
  });
});

describe("lingering injuries", () => {
  const table = (rules: TableRules) => fight([pc("nessa", { faction_id: "players", hp: 20, max_hp: 20 }), combatant("orc", { faction_id: "enemy", hp: 20, max_hp: 20 })], [], { rules });

  it("asks nothing when the rule is off", () => {
    expect(run(table(NO_TABLE_RULES), hit("nessa", 20, true)).pendingEvents).toEqual([]);
  });

  // Bug caught: wrong text, a save on a card that has none, or hidden from the player it is about.
  it("asks for a lasting injury after a critical hit, with no save", () => {
    const [card] = run(table(on("lingering_injuries")), hit("nessa", 3, true)).pendingEvents;
    expect(card).toMatchObject({
      id: "rule:lingering:nessa:0", label: "Lingering injury: nessa", shown: true, instance_ids: ["nessa"], save: null,
      effects: [{ kind: "note", text: "A lasting injury: roll on your table's injuries" }],
    });
  });

  // Bug caught: a critical hit that is also the one reducing to 0 asking twice.
  it("asks once for a critical hit that also drops them to 0", () => {
    expect(run(table(on("lingering_injuries")), hit("nessa", 25, true)).pendingEvents).toHaveLength(1);
  });

  it("asks when they are reduced to 0 without a critical hit, and not for an ordinary hit, healing, a monster or a monster's crit", () => {
    const rules = on("lingering_injuries");
    expect(run(table(rules), hit("nessa", 25)).pendingEvents).toHaveLength(1);
    expect(run(table(rules), hit("nessa", 5)).pendingEvents).toEqual([]);
    expect(run(table(rules), { type: "adjust_hp", instanceId: "nessa", delta: 5, critical: true }).pendingEvents).toEqual([]);
    expect(run(table(rules), hit("orc", 30, true)).pendingEvents).toEqual([]);
  });

  // Bug caught: a character already at 0 who is hit again (hp stays 0) asking again as if just reduced.
  it("does not ask again for a hit on a character already down", () => {
    const state = run(run(table(on("lingering_injuries")), hit("nessa", 25)), hit("nessa", 3));
    expect(state.pendingEvents).toHaveLength(1);
  });
});

describe("the rules together", () => {
  // Bug caught: the cards of two rules overwriting each other or sharing an id.
  it("raises a massive damage card and a lingering injury card for one critical hit, with different ids", () => {
    const state = fight([pc("nessa", { faction_id: "players", hp: 20, max_hp: 20 })], [], { rules: on("massive_damage", "lingering_injuries") });
    const after = run(state, hit("nessa", 12, true));
    expect(after.pendingEvents.map((p) => p.id)).toEqual(["rule:massive:nessa:0", "rule:lingering:nessa:0"]);
  });
});
