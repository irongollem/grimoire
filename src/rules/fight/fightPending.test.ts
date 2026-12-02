/**
 * An event with an `effect` action changes nothing when it fires: it waits for the DM (#911 wave 7), and what it does lands on
 * creatures only through the fight's own commands. Every expected id and creature is worked out in the comment above it.
 */
import { describe, expect, it } from "vitest";
import type { EncounterEvent, PendingEvent } from "@/types/encounter.types";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { applyFightCommand, FIGHT_OWN_COMMAND_TYPES } from "./fightCommands.ts";
import { fireFightEvent } from "./fightEvents.ts";
import { combatant, deepFreeze, deps, fight, pc } from "./fightTestKit.ts";

const disadvantage: PassiveEffect[] = [{ kind: "d20_mode", test: { roll: "save" }, mode: "disadvantage" }];

function gas(over: Partial<Extract<EncounterEvent["actions"][number], { type: "effect" }>> = {}, event: Partial<EncounterEvent> = {}): EncounterEvent {
  return {
    id: "gas",
    name: "Poison gas",
    trigger: { type: "manual" },
    fire_once: false,
    is_player_visible: true,
    actions: [{ type: "effect", targets: "everyone", save: { ability: "con", dc: 13 }, effects: disadvantage, ...over }],
    ...event,
  };
}

const crowd = () => [
  pc("nessa", { faction_id: "players" }),
  combatant("goblin", { faction_id: "enemy" }),
  combatant("ghost", { faction_id: "enemy", hp: 0 }),
  combatant("guide", { faction_id: "ally" }),
  combatant("cat", { faction_id: "neutral" }),
];

const waiting = (state: ReturnType<typeof fight>): PendingEvent[] => state.pendingEvents;

describe("an effect action coming up", () => {
  // Nothing is applied by firing: the creatures, the round and the order are as they were; only the list of waiting events grows.
  it("fails if firing the event changes a creature instead of waiting for the DM", () => {
    const state = deepFreeze(fight(crowd(), [gas()]));
    const { state: after, effects } = fireFightEvent(state, "gas", deps());
    expect(after.combatants).toEqual(state.combatants);
    expect(effects).toEqual([]);
    expect(waiting(after)).toHaveLength(1);
    expect(waiting(after)[0]).toMatchObject({ event_id: "gas", label: "Poison gas", shown: true, save: { ability: "con", dc: 13 }, effects: disadvantage, asked: false, results: {} });
  });

  // "everyone": all five, minus the ghost, a monster at 0 hit points (a character at 0 would still be dying, not gone).
  it("fails if everyone leaves out someone standing or takes in a monster that is down", () => {
    const after = fireFightEvent(fight([...crowd(), pc("downed", { hp: 0 })], [gas()]), "gas", deps()).state;
    expect(waiting(after)[0].instance_ids).toEqual(["nessa", "goblin", "guide", "cat", "downed"]);
  });

  it("fails if party reaches anyone but the characters", () => {
    const after = fireFightEvent(fight(crowd(), [gas({ targets: "party" })]), "gas", deps()).state;
    expect(waiting(after)[0].instance_ids).toEqual(["nessa"]);
  });

  // The opposition is every monster not standing with the table: the players' own, their allies and the bystanders are not enemies.
  it("fails if enemies reaches an ally, a bystander, a character or a fallen monster", () => {
    const after = fireFightEvent(fight(crowd(), [gas({ targets: "enemies" })]), "gas", deps()).state;
    expect(waiting(after)[0].instance_ids).toEqual(["goblin"]);
  });

  it("fails if an event nobody is left for still waits", () => {
    const state = fight([pc("nessa", { faction_id: "players" })], [gas({ targets: "enemies" })]);
    const { state: after } = fireFightEvent(state, "gas", deps());
    expect(waiting(after)).toEqual([]);
    expect(after.eventsFired).toEqual(["gas"]);
  });

  it("fails if the players may read the name of an event the DM did not mark visible", () => {
    const after = fireFightEvent(fight(crowd(), [gas({}, { is_player_visible: undefined })]), "gas", deps()).state;
    expect(waiting(after)[0].shown).toBe(false);
  });

  // The browser and the server both number the coming-up from the state they hold: first :0. While :0 waits, a second firing is :1;
  // once :0 is applied (it sits on a creature) the next is still :1, so an effect already on a creature is never replaced by the new one.
  it("fails if a second firing reuses the id of one that waits or is applied", () => {
    const first = fireFightEvent(fight(crowd(), [gas()]), "gas", deps()).state;
    expect(waiting(first)[0].id).toBe("gas:0");
    const second = fireFightEvent(first, "gas", deps()).state;
    expect(waiting(second).map((p) => p.id)).toEqual(["gas:0", "gas:1"]);
    const applied = applyFightCommand(first, { type: "apply_event", id: "gas:0", instanceIds: ["goblin"] }, deps()).state;
    expect(waiting(fireFightEvent(applied, "gas", deps()).state).map((p) => p.id)).toEqual(["gas:1"]);
  });

  it("fails if two effect actions of one event get one id", () => {
    const event = gas();
    event.actions = [...gas().actions, ...gas({ targets: "party" }).actions];
    const after = fireFightEvent(fight(crowd(), [event]), "gas", deps()).state;
    expect(waiting(after).map((p) => p.id)).toEqual(["gas:0", "gas:1"]);
  });

  // The spawn comes first in the event, so the creature it brings is among those the gas reaches.
  it("fails if an effect does not reach a creature an earlier action of the same event spawned", () => {
    const event = gas({ targets: "enemies" });
    event.actions = [{ type: "spawn_combatants", spawns: [{ monster_id: "m-goblin", faction_id: "enemy", count: 1 }] }, event.actions[0]];
    const after = fireFightEvent(fight([pc("nessa", { faction_id: "players" })], [event]), "gas", deps()).state;
    expect(waiting(after)[0].instance_ids).toEqual(after.combatants.filter((c) => c.type === "monster").map((c) => c.instance_id));
    expect(waiting(after)[0].instance_ids).toHaveLength(1);
  });
});

describe("the commands for a waiting event", () => {
  const waitingFight = (over: Partial<Extract<EncounterEvent["actions"][number], { type: "effect" }>> = {}) =>
    fireFightEvent(fight(crowd(), [gas(over)]), "gas", deps()).state;
  const run = (state: ReturnType<typeof fight>, command: Parameters<typeof applyFightCommand>[1]) => applyFightCommand(deepFreeze(state), command, deps()).state;

  it("lists every one of them as the fight's own command", () => {
    expect([...FIGHT_OWN_COMMAND_TYPES]).toEqual(expect.arrayContaining(["ask_event_saves", "set_event_result", "apply_event", "skip_event", "end_fight_effect"]));
  });

  // Asking narrows the entry to those asked: the rest are not owed a save.
  it("fails if asking for saves keeps a creature the DM did not ask or asks someone who was never in the event", () => {
    const after = run(waitingFight(), { type: "ask_event_saves", id: "gas:0", instanceIds: ["nessa", "stranger"] });
    expect(waiting(after)[0]).toMatchObject({ asked: true, instance_ids: ["nessa"] });
  });

  it("fails if asking again narrows away a creature that already rolled", () => {
    const asked = run(waitingFight(), { type: "ask_event_saves", id: "gas:0", instanceIds: ["nessa", "goblin"] });
    const rolled = run(asked, { type: "set_event_result", id: "gas:0", instanceId: "nessa", total: 9, passed: false });
    expect(run(rolled, { type: "ask_event_saves", id: "gas:0", instanceIds: ["goblin"] })).toBe(rolled);
  });

  it("fails if an event with no save can be asked for saves", () => {
    const state = waitingFight({ save: null });
    expect(run(state, { type: "ask_event_saves", id: "gas:0", instanceIds: ["nessa"] })).toBe(state);
  });

  it("fails if a result is kept for a creature that is not in the event, or an unknown event changes anything", () => {
    const state = waitingFight({ targets: "party" });
    expect(run(state, { type: "set_event_result", id: "gas:0", instanceId: "goblin", total: 5, passed: false })).toBe(state);
    expect(run(state, { type: "set_event_result", id: "nope", instanceId: "nessa", total: 5, passed: false })).toBe(state);
    expect(run(state, { type: "apply_event", id: "nope", instanceIds: ["nessa"] })).toBe(state);
    expect(run(state, { type: "skip_event", id: "nope" })).toBe(state);
    expect(run(state, { type: "end_fight_effect", id: "nope" })).toBe(state);
  });

  it("fails if the DM's own pass or fail (no total) is not kept, or overwrites nothing when changed", () => {
    const state = waitingFight({ targets: "party" });
    const marked = run(state, { type: "set_event_result", id: "gas:0", instanceId: "nessa", total: null, passed: true });
    expect(waiting(marked)[0].results).toEqual({ nessa: { total: null, passed: true } });
    const changed = run(marked, { type: "set_event_result", id: "gas:0", instanceId: "nessa", total: null, passed: false });
    expect(waiting(changed)[0].results).toEqual({ nessa: { total: null, passed: false } });
  });

  // Applied to the failed (the caller's list) intersected with the entry: "stranger" was never in it, "guide" is in it but was not named.
  it("fails if applying lands on a creature outside the entry or one that was not named, or leaves the entry waiting", () => {
    const after = run(waitingFight(), { type: "apply_event", id: "gas:0", instanceIds: ["goblin", "ghost", "stranger"] });
    expect(after.combatants.filter((c) => c.fight_effects !== undefined).map((c) => c.instance_id)).toEqual(["goblin"]);
    expect(after.combatants[1].fight_effects).toEqual([{ id: "gas:0", label: "Poison gas", shown: true, effects: disadvantage }]);
    expect(waiting(after)).toEqual([]);
  });

  // The gas reaches only the characters: the goblin is a creature of the fight, but not of the entry, so naming it applies nothing to it.
  it("fails if applying lands on a creature the event never reached", () => {
    const after = run(waitingFight({ targets: "party" }), { type: "apply_event", id: "gas:0", instanceIds: ["nessa", "goblin"] });
    expect(after.combatants.filter((c) => c.fight_effects !== undefined).map((c) => c.instance_id)).toEqual(["nessa"]);
  });

  it("fails if skipping touches a creature, or leaves the entry waiting", () => {
    const state = waitingFight();
    const after = run(state, { type: "skip_event", id: "gas:0" });
    expect(waiting(after)).toEqual([]);
    expect(after.combatants).toBe(state.combatants);
  });

  it("fails if applying the same event twice stacks it on the creature", () => {
    const once = run(waitingFight(), { type: "apply_event", id: "gas:0", instanceIds: ["goblin"] });
    const again = { ...once, pendingEvents: waitingFight().pendingEvents };
    const twice = run(again, { type: "apply_event", id: "gas:0", instanceIds: ["goblin"] });
    expect(twice.combatants[1].fight_effects).toHaveLength(1);
  });

  it("fails if ending an effect leaves it on a creature, or leaves an empty list behind", () => {
    const applied = run(waitingFight(), { type: "apply_event", id: "gas:0", instanceIds: ["goblin", "nessa"] });
    const ended = run(applied, { type: "end_fight_effect", id: "gas:0" });
    expect(ended.combatants.every((c) => !("fight_effects" in c))).toBe(true);
  });

  it("fails if ending one effect ends another the creature holds", () => {
    const one = run(waitingFight(), { type: "apply_event", id: "gas:0", instanceIds: ["goblin"] });
    const second = fireFightEvent(one, "gas", deps()).state;
    const both = run(second, { type: "apply_event", id: "gas:1", instanceIds: ["goblin"] });
    const ended = run(both, { type: "end_fight_effect", id: "gas:0" });
    expect(ended.combatants[1].fight_effects?.map((f) => f.id)).toEqual(["gas:1"]);
  });

  // A creature that leaves the fight leaves the entry (and its roll); an entry nobody is left in goes with the last of them.
  it("fails if a removed creature stays in a waiting event, or an entry nobody is left in stays", () => {
    const state = run(waitingFight({ targets: "party" }), { type: "set_event_result", id: "gas:0", instanceId: "nessa", total: 4, passed: false });
    const withGoblin = { ...state, pendingEvents: [{ ...state.pendingEvents[0], instance_ids: ["nessa", "goblin"], results: { ...state.pendingEvents[0].results, goblin: { total: 3, passed: false } } }] };
    const gone = run(withGoblin, { type: "remove_combatant", instanceId: "goblin" });
    expect(waiting(gone)[0].instance_ids).toEqual(["nessa"]);
    expect(Object.keys(waiting(gone)[0].results)).toEqual(["nessa"]);
    expect(waiting(run(gone, { type: "remove_combatant", instanceId: "nessa" }))).toEqual([]);
  });
});
