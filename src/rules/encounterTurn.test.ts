import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import { describe, expect, it } from "vitest";
import {
  actionAvailability,
  actionUseKey,
  actionLimit,
  canStepBack,
  reduceEncounterTurn,
  type EncounterTurnCommand,
  type EncounterTurnEvent,
  type EncounterTurnState,
} from "@/rules/encounterTurn";
import type { AppliedCondition } from "@/types/condition.types";
import { sortCombatantsByInitiative } from "@/rules/combatantSort";
import { dyingStatus } from "@/rules/dying";
import type { RunCombatant, WildshapeState } from "@/types/encounter.types";
import type { StatBlockEntry } from "@/types/statBlock.types";

function combatant(id: string, over: Partial<RunCombatant> = {}): RunCombatant {
  return {
    instance_id: id,
    type: "monster",
    name: id,
    faction_id: "f",
    initiative: 10,
    hp: 10,
    max_hp: 10,
    ac: "12",
    conditions: [],
    curses: [],
    death_saves: { successes: 0, failures: 0 },
    dex_mod: 0,
    ...over,
  };
}

function pc(id = "p-1", over: Partial<RunCombatant> = {}): RunCombatant {
  return combatant(id, { type: "player", party_member_id: `pm-${id}`, ...over });
}

function stateOf(combatants: RunCombatant[], over: Partial<EncounterTurnState> = {}): EncounterTurnState {
  return {
    combatants,
    round: 1,
    activeIndex: 0,
    started: true,
    randomizeInitiativeEachRound: false,
    ruleset: "2014",
    lairEnabled: false,
    lairOwnerInstanceId: null,
    lairFiredRounds: [],
    ...over,
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function run(state: EncounterTurnState, command: EncounterTurnCommand, deps?: { rollD20?: () => number; rollD6?: () => number }) {
  return reduceEncounterTurn(deepFreeze(structuredClone(state)), command, deps);
}

const types = (events: EncounterTurnEvent[]) => events.map((e) => e.type);
const find = (s: EncounterTurnState, id: string) => {
  const c = s.combatants.find((x) => x.instance_id === id);
  if (!c) throw new Error(`no ${id}`);
  return c;
};

describe("turn order", () => {
  const trio = () => [combatant("a", { initiative: 20 }), combatant("b", { initiative: 15 }), combatant("c", { initiative: 5 })];

  it("steps forward and emits turn_ended, turn_started, check_events", () => {
    const { state, events } = run(stateOf(trio()), { type: "next_turn" });
    expect(state.activeIndex).toBe(1);
    expect(state.round).toBe(1);
    expect(events).toEqual([
      { type: "turn_ended", instanceId: "a" },
      { type: "turn_started", instanceId: "b" },
      { type: "check_events", reason: "turn" },
    ]);
  });

  it("wraps into a new round: turn_ended, round_started, turn_started", () => {
    const { state, events } = run(stateOf(trio(), { activeIndex: 2 }), { type: "next_turn" });
    expect(state).toMatchObject({ activeIndex: 0, round: 2 });
    expect(events).toEqual([
      { type: "turn_ended", instanceId: "c" },
      { type: "round_started", round: 2 },
      { type: "turn_started", instanceId: "a" },
      { type: "check_events", reason: "turn" },
    ]);
  });

  it("skips dead monsters but not downed players", () => {
    const list = [combatant("a", { initiative: 20 }), combatant("dead", { initiative: 15, hp: 0 }), pc("p", { initiative: 10, hp: 0 })];
    expect(run(stateOf(list), { type: "next_turn" }).state.activeIndex).toBe(2);
    expect(run(stateOf(list, { activeIndex: 2 }), { type: "next_turn" }).state).toMatchObject({ activeIndex: 0, round: 2 });
  });

  it("does nothing when nobody is alive", () => {
    const list = [combatant("a", { hp: 0 })];
    const { state, events } = run(stateOf(list), { type: "next_turn" });
    expect(state.activeIndex).toBe(0);
    expect(events).toEqual([]);
  });

  it("prev_turn steps back, into the previous round only when there is one", () => {
    expect(run(stateOf(trio(), { activeIndex: 1 }), { type: "prev_turn" }).state.activeIndex).toBe(0);
    expect(run(stateOf(trio(), { round: 3 }), { type: "prev_turn" }).state).toMatchObject({ activeIndex: 2, round: 2 });
    expect(run(stateOf(trio(), { round: 1 }), { type: "prev_turn" }).state).toMatchObject({ activeIndex: 0, round: 1 });
  });

  // PHB 2014 "Surprise" (a surprised creature cannot act or react until its first turn ends)
  it("clears surprise at the END of the surprised combatant's turn", () => {
    const list = [combatant("a", { initiative: 20, surprised: true }), combatant("b", { initiative: 5 })];
    const { state, events } = run(stateOf(list), { type: "next_turn" });
    expect(find(state, "a").surprised).toBe(false);
    expect(types(events)).toEqual(["turn_ended", "surprise_cleared", "turn_started", "check_events"]);
  });

  it("refreshes reaction and legendary pool at the START of the next combatant's turn", () => {
    const list = [
      combatant("a", { initiative: 20, reactionUsed: true }),
      combatant("b", { initiative: 5, reactionUsed: true, legendary_action_cap: 3, legendary_actions_remaining: 0 }),
    ];
    const { state } = run(stateOf(list), { type: "next_turn" });
    expect(find(state, "a").reactionUsed).toBe(true);
    expect(find(state, "b")).toMatchObject({ reactionUsed: false, legendary_actions_remaining: 3 });
  });

  it("reshuffles initiative on a new round with the injected roller", () => {
    const list = [combatant("a", { initiative: 20 }), combatant("b", { initiative: 5, dex_mod: 2, reactionUsed: true })];
    const rolls = [3, 18];
    const { state, events } = run(
      stateOf(list, { activeIndex: 1, randomizeInitiativeEachRound: true }),
      { type: "next_turn" },
      { rollD20: () => rolls.shift() ?? 1 },
    );
    expect(find(state, "a").initiative).toBe(3);
    expect(find(state, "b").initiative).toBe(20);
    expect(state).toMatchObject({ round: 2, activeIndex: 0 });
    expect(find(state, "b").reactionUsed).toBe(false);
    expect(events).toEqual([
      { type: "turn_ended", instanceId: "b" },
      { type: "round_started", round: 2 },
      { type: "turn_started", instanceId: "b" },
      { type: "check_events", reason: "turn" },
    ]);
  });

  it("re-rolls a character with their initiative extras and the table's condition rules", () => {
    // #1149: the re-roll used DEX alone. An Alert character (+2 DEX, +5) at 2024 Exhaustion 1 (d20 tests -2)
    // rolls 10 + 2 + 5 - 2 = 15. Under the 2014 rules the same exhaustion is disadvantage, not a penalty.
    const exhausted = [{ name: "Exhaustion", level: 1 }];
    const list = [
      combatant("a", { initiative: 20 }),
      combatant("pc", { type: "player", initiative: 5, dex_mod: 2, initiative_extra: 5, conditions: exhausted }),
    ];
    const at2024 = run(stateOf(list, { activeIndex: 1, randomizeInitiativeEachRound: true, ruleset: "2024" }), { type: "next_turn" }, { rollD20: () => 10 });
    expect(find(at2024.state, "pc").initiative).toBe(15);
    const rolls = [10, 4, 10];
    const at2014 = run(stateOf(list, { activeIndex: 1, randomizeInitiativeEachRound: true, ruleset: "2014" }), { type: "next_turn" }, { rollD20: () => rolls.shift() ?? 1 });
    expect(find(at2014.state, "pc").initiative).toBe(4 + 2 + 5);
  });

  it("re-rolls a creature with what the fight's events do to it", () => {
    // #911 wave 7: the round's re-roll read the combatant alone, so an event's bonus to initiative held for the first roll only.
    const bonus: PassiveEffect[] = [{ kind: "d20_bonus", test: { roll: "initiative" }, add: [{ kind: "flat", value: 3 }] }];
    const list = [
      combatant("a", { initiative: 20 }),
      combatant("b", { initiative: 5, dex_mod: 2, fight_effects: [{ id: "e:0", label: "War drums", shown: true, effects: bonus }] }),
    ];
    const { state } = run(stateOf(list, { activeIndex: 1, randomizeInitiativeEachRound: true }), { type: "next_turn" }, { rollD20: () => 10 });
    expect(find(state, "b").initiative).toBe(15);
  });

  it("does not reshuffle mid-round", () => {
    const { state } = run(stateOf(trio(), { randomizeInitiativeEachRound: true }), { type: "next_turn" }, { rollD20: () => 1 });
    expect(find(state, "a").initiative).toBe(20);
  });

  it("start_combat begins round 1 at the top", () => {
    const { state, events } = run(stateOf(trio(), { started: false, round: 0, activeIndex: 2 }), { type: "start_combat" });
    expect(state).toMatchObject({ started: true, round: 1, activeIndex: 0 });
    expect(events).toEqual([
      { type: "round_started", round: 1 },
      { type: "turn_started", instanceId: "a" },
      // Bug caught: an event set for round 1 waited until the first creature had had its turn.
      { type: "check_events", reason: "turn" },
    ]);
  });
});

describe("hit points and dying", () => {
  // PHB 2014 "Instant Death"
  it("instant death writes three failures", () => {
    const { state, events } = run(stateOf([pc("p-1", { hp: 10 })]), { type: "adjust_hp", instanceId: "p-1", delta: -25 });
    expect(find(state, "p-1").death_saves.failures).toBe(3);
    expect(events).toContainEqual({ type: "dying_outcome", instanceId: "p-1", outcome: "died" });
    expect(events.at(-1)).toEqual({ type: "check_events", reason: "hp" });
    const persisted = events.find((e) => e.type === "player_persist");
    expect(persisted).toMatchObject({ partyMemberId: "pm-p-1", patch: { current_hp: 0, death_save_failures: 3 } });
  });

  it("an ordinary hit on a conscious PC does not touch saves or conditions", () => {
    const { events } = run(stateOf([pc("p-1", { hp: 10 })]), { type: "adjust_hp", instanceId: "p-1", delta: -3 });
    const patch = events.flatMap((e) => (e.type === "player_persist" ? [e.patch] : []))[0];
    expect(patch).toEqual({ current_hp: 7, temp_hp: 0, wildshape_state: null });
    expect(types(events)).not.toContain("dying_outcome");
  });

  it("a critical hit on a downed PC is two failures", () => {
    const { state } = run(stateOf([pc("p-1", { hp: 0 })]), { type: "adjust_hp", instanceId: "p-1", delta: -1, critical: true });
    expect(find(state, "p-1").death_saves.failures).toBe(2);
  });

  it("healing a dead PC is refused and reports it", () => {
    const dead = pc("p-1", { hp: 0, death_saves: { successes: 0, failures: 3 } });
    const { state, events } = run(stateOf([dead]), { type: "adjust_hp", instanceId: "p-1", delta: 5 });
    expect(find(state, "p-1").hp).toBe(0);
    expect(events).toContainEqual({ type: "dying_outcome", instanceId: "p-1", outcome: "healing-refused-dead" });
  });

  it("monsters lose HP, absorb into temp HP first, and never persist", () => {
    const { state, events } = run(stateOf([combatant("m", { hp: 10, temp_hp: 4 })]), { type: "adjust_hp", instanceId: "m", delta: -6 });
    expect(find(state, "m")).toMatchObject({ hp: 8 });
    expect(find(state, "m").temp_hp).toBeUndefined();
    expect(events).toEqual([{ type: "check_events", reason: "hp" }]);
  });

  it("unknown ids change nothing and raise nothing", () => {
    const start = stateOf([combatant("m")]);
    const { state, events } = run(start, { type: "adjust_hp", instanceId: "nope", delta: -1 });
    expect(state).toEqual(start);
    expect(events).toEqual([]);
  });

  it("set_hp clamps, puts a PC down at 0 and stands them up above 0", () => {
    const down = run(stateOf([pc("p-1", { hp: 5 })]), { type: "set_hp", instanceId: "p-1", value: -3 });
    expect(find(down.state, "p-1")).toMatchObject({ hp: 0, conditions: [{ name: "Unconscious" }] });
    const up = run(down.state, { type: "set_hp", instanceId: "p-1", value: 4 });
    expect(find(up.state, "p-1")).toMatchObject({ hp: 4, conditions: [] });
    expect(up.events.at(-1)).toEqual({ type: "check_events", reason: "hp" });
  });

  it("set_max_hp keeps a full combatant full, and clamps otherwise", () => {
    expect(find(run(stateOf([combatant("m", { hp: 2, max_hp: 2 })]), { type: "set_max_hp", instanceId: "m", value: 11 }).state, "m")).toMatchObject({ hp: 11, max_hp: 11 });
    expect(find(run(stateOf([combatant("m", { hp: 8, max_hp: 10 })]), { type: "set_max_hp", instanceId: "m", value: 5 }).state, "m")).toMatchObject({ hp: 5, max_hp: 5 });
  });

  // Bug: the DM's max-HP edit on a character persisted the fight's number over the stored hit dice maximum on its row, or changed nothing.
  it("set_max_hp on a character sets the fight's own maximum, clamps current hit points and writes no maximum to its row", () => {
    const lowered = run(stateOf([pc("p-1", { hp: 40, max_hp: 45 })]), { type: "set_max_hp", instanceId: "p-1", value: 30 });
    expect(find(lowered.state, "p-1")).toMatchObject({ hp: 30, max_hp: 30 });
    const patches = lowered.events.flatMap((e) => (e.type === "player_persist" ? [e.patch] : []));
    expect(patches).toEqual([{ current_hp: 30 }]);
    expect(find(run(stateOf([pc("p-1", { hp: 45, max_hp: 45 })]), { type: "set_max_hp", instanceId: "p-1", value: 50 }).state, "p-1")).toMatchObject({ hp: 50, max_hp: 50 });
  });

  // Bug: a heal on a character with 2014 Exhaustion 4 filled it to the seeded 45 instead of its halved 22.
  it("a heal stops at the maximum the combatant's own conditions leave it", () => {
    const exhausted = pc("p-1", { hp: 10, max_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }] });
    const { state } = run(stateOf([exhausted]), { type: "adjust_hp", instanceId: "p-1", delta: 40 });
    expect(find(state, "p-1").hp).toBe(22);
    // The seeded number is the fight's, not the row's: nothing in the persisted patch carries a maximum.
    const { events } = run(stateOf([exhausted]), { type: "adjust_hp", instanceId: "p-1", delta: 40 });
    expect(events.flatMap((e) => (e.type === "player_persist" ? Object.keys(e.patch) : []))).not.toContain("max_hp");
    expect(find(run(stateOf([pc("p-2", { hp: 10, max_hp: 45 })]), { type: "adjust_hp", instanceId: "p-2", delta: 40 }).state, "p-2").hp).toBe(45);
  });

  // Bug: massive damage was measured against the seeded maximum, so a halved character survived a blow that kills it.
  it("massive damage at 0 hit points is measured against the maximum with its conditions", () => {
    const down = pc("p-1", { hp: 0, max_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }, { name: "Unconscious" }] });
    expect(find(run(stateOf([down]), { type: "adjust_hp", instanceId: "p-1", delta: -22 }).state, "p-1").death_saves.failures).toBe(3);
    const whole = pc("p-2", { hp: 0, max_hp: 45, conditions: [{ name: "Unconscious" }] });
    expect(find(run(stateOf([whole]), { type: "adjust_hp", instanceId: "p-2", delta: -22 }).state, "p-2").death_saves.failures).toBe(1);
  });

  // Bug: set_hp clamped to the seeded maximum with Exhaustion on.
  it("set_hp clamps to the maximum with the combatant's conditions", () => {
    const exhausted = pc("p-1", { hp: 10, max_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }] });
    expect(find(run(stateOf([exhausted]), { type: "set_hp", instanceId: "p-1", value: 40 }).state, "p-1").hp).toBe(22);
  });

  it("set_max_hp never goes below 1", () => {
    const { state } = run(stateOf([combatant("m", { hp: 5, max_hp: 10 })]), { type: "set_max_hp", instanceId: "m", value: 0 });
    expect(find(state, "m")).toMatchObject({ hp: 1, max_hp: 1 });
  });

  // PHB 2014 "Temporary Hit Points" (they do not stack; keep the higher)
  it("temp HP never stacks", () => {
    const { state, events } = run(stateOf([pc("p-1", { temp_hp: 8 })]), { type: "set_temp_hp", instanceId: "p-1", value: 5 });
    expect(find(state, "p-1").temp_hp).toBe(8);
    expect(events[0]).toMatchObject({ type: "player_persist", patch: { temp_hp: 8 } });
  });
});

describe("size override (Enlarge/Reduce)", () => {
  it("sets and clears a creature's size for the fight without touching its own", () => {
    const grown = run(stateOf([pc("p-1", { size: "medium" })]), { type: "set_size_override", instanceId: "p-1", size: "large" });
    expect(find(grown.state, "p-1")).toMatchObject({ size: "medium", size_override: "large" });
    expect(grown.events).toEqual([]);
    const cleared = run(grown.state, { type: "set_size_override", instanceId: "p-1", size: null });
    expect(find(cleared.state, "p-1").size_override).toBeNull();
  });

  it("is a no-op for a combatant that is not in the fight", () => {
    const state = stateOf([pc("p-1")]);
    expect(run(state, { type: "set_size_override", instanceId: "ghost", size: "huge" }).state.combatants).toEqual(state.combatants);
  });
});

describe("wild shape", () => {
  const form: WildshapeState = { monster_id: "bear", beast_name: "Bear", beast_image_url: null, beast_hp: 20, beast_max_hp: 20, beast_ac: "11", beast_dex: 10 };

  it("enters with temp HP and persists, then reverts", () => {
    const entered = run(stateOf([pc("p-1")]), { type: "enter_wildshape", instanceId: "p-1", form, wildshapesUsed: 1, tempHp: 6 });
    expect(find(entered.state, "p-1")).toMatchObject({ wildshape: form, temp_hp: 6, hp: 10 });
    expect(entered.events[0]).toMatchObject({ patch: { wildshapes_used: 1, temp_hp: 6, wildshape_state: form } });
    const reverted = run(entered.state, { type: "revert_wildshape", instanceId: "p-1" });
    expect(find(reverted.state, "p-1").wildshape).toBeUndefined();
    expect(reverted.events).toEqual([{ type: "player_persist", partyMemberId: "pm-p-1", patch: { wildshape_state: null } }]);
  });

  it("a beast form's size reaches the combatant and the saved sheet", () => {
    const large: WildshapeState = { ...form, beast_size: "large" };
    const { state, events } = run(stateOf([pc("p-1")]), { type: "enter_wildshape", instanceId: "p-1", form: large, wildshapesUsed: 1 });
    expect(find(state, "p-1").wildshape?.beast_size).toBe("large");
    expect(events[0]).toMatchObject({ patch: { wildshape_state: { beast_size: "large" } } });
  });

  it("entering a form that grants no temp HP leaves the existing temp HP out of the save", () => {
    const { events } = run(stateOf([pc("p-1", { temp_hp: 4 })]), { type: "enter_wildshape", instanceId: "p-1", form, wildshapesUsed: 1 });
    expect(events[0]).toMatchObject({ patch: { wildshapes_used: 1 } });
    expect(events[0]).not.toHaveProperty("patch.temp_hp");
  });

  it("reverting with no form is a no-op", () => {
    const { events } = run(stateOf([pc("p-1")]), { type: "revert_wildshape", instanceId: "p-1" });
    expect(events).toEqual([]);
  });

  it("dropping the beast to 0 ends the form before the final persist", () => {
    const start = stateOf([pc("p-1", { wildshape: form })]);
    const { state, events } = run(start, { type: "adjust_hp", instanceId: "p-1", delta: -25 });
    expect(find(state, "p-1").wildshape).toBeUndefined();
    const persists = events.filter((e) => e.type === "player_persist");
    expect(persists[0]).toMatchObject({ patch: { wildshape_state: null } });
    expect(persists).toHaveLength(2);
  });
});

describe("conditions, flags and pools", () => {
  it("applies, removes and replaces conditions, persisting players", () => {
    const on = run(stateOf([pc("p-1")]), { type: "apply_condition", instanceId: "p-1", condition: { name: "Prone" } });
    expect(find(on.state, "p-1").conditions).toEqual([{ name: "Prone" }]);
    expect(on.events[0]).toMatchObject({ type: "player_persist", patch: { conditions: [{ name: "Prone" }] } });
    const off = run(on.state, { type: "remove_condition", instanceId: "p-1", name: "Prone" });
    expect(find(off.state, "p-1").conditions).toEqual([]);
    const set = run(off.state, {
      type: "set_conditions",
      instanceId: "p-1",
      conditions: [{ name: "Exhaustion", level: 2 }],
    });
    expect(set.events[0]).toMatchObject({ patch: { conditions: [{ name: "Exhaustion", level: 2 }] } });
  });

  it("a freshly applied condition owes nothing and is not armed", () => {
    const { state } = run(stateOf([combatant("m")]), {
      type: "apply_condition",
      instanceId: "m",
      condition: { name: "Dazed", ends: { kind: "turn", at: "end", of: "self", armed: true }, due: { save: true } },
    });
    expect(find(state, "m").conditions).toEqual([{ name: "Dazed", ends: { kind: "turn", at: "end", of: "self", armed: false } }]);
  });

  it("an edit keeps an owed roll and an armed end that still apply", () => {
    const held: AppliedCondition = {
      name: "Held",
      ends: { kind: "save", ability: "wis", dc: 14, at: "end" },
      ongoing: { dice: "1d6", type: "fire", at: "start" },
      due: { save: true, damage: true },
    };
    const dazed: AppliedCondition = { name: "Dazed", ends: { kind: "turn", at: "end", of: "self", armed: true } };
    const s = stateOf([combatant("m", { conditions: [held, dazed] })]);
    const { due: _due, ...heldUnflagged } = held;
    const edited = run(s, { type: "apply_condition", instanceId: "m", condition: { ...heldUnflagged, source: { id: "x", spell: "Hold" } } });
    expect(find(edited.state, "m").conditions[0]).toMatchObject({ due: { save: true, damage: true } });
    const noLongerSave = run(s, { type: "apply_condition", instanceId: "m", condition: { name: "Held", ongoing: held.ongoing } });
    expect(find(noLongerSave.state, "m").conditions[0]).toEqual({ name: "Held", ongoing: held.ongoing, due: { damage: true } });
    const rearmed = run(s, { type: "apply_condition", instanceId: "m", condition: { name: "Dazed", ends: { kind: "turn", at: "end", of: "self" } } });
    expect(find(rearmed.state, "m").conditions[1]).toMatchObject({ ends: { armed: true } });
    const moved = run(s, { type: "apply_condition", instanceId: "m", condition: { name: "Dazed", ends: { kind: "turn", at: "start", of: "self" } } });
    expect(find(moved.state, "m").conditions[1]).toMatchObject({ ends: { armed: false } });
  });

  // #1125 decision 10/11: the turn card's tallies belong to one turn only.
  it("a new turn starts with full speed, action and bonus action", () => {
    const list = [
      combatant("a", { initiative: 20 }),
      combatant("b", { initiative: 5, movement_used: 25, action_used: true, bonus_used: true }),
    ];
    const { state } = run(stateOf(list), { type: "next_turn" });
    expect(find(state, "b")).toMatchObject({ movement_used: 0, action_used: false, bonus_used: false });
  });

  it("the turn's tallies of someone whose turn is not starting are left alone", () => {
    const list = [combatant("a", { initiative: 20, movement_used: 15, action_used: true }), combatant("b", { initiative: 5 })];
    const { state } = run(stateOf(list), { type: "next_turn" });
    expect(find(state, "a")).toMatchObject({ movement_used: 15, action_used: true });
  });

  it("moves add up over a turn, and an undo takes exactly its own feet back", () => {
    const s = stateOf([combatant("m")]);
    const one = run(s, { type: "record_move", instanceId: "m", feet: 20 }).state;
    const two = run(one, { type: "record_move", instanceId: "m", feet: 10 }).state;
    expect(find(two, "m").movement_used).toBe(30);
    expect(find(run(two, { type: "undo_move", instanceId: "m", feet: 10 }).state, "m").movement_used).toBe(20);
  });

  it("an undo never leaves less than nothing moved", () => {
    const s = stateOf([combatant("m", { movement_used: 5 })]);
    expect(find(run(s, { type: "undo_move", instanceId: "m", feet: 20 }).state, "m").movement_used).toBe(0);
  });

  it("marks and clears the action and the bonus action on their own", () => {
    const s = stateOf([combatant("m")]);
    const used = run(run(s, { type: "set_action_used", instanceId: "m", used: true }).state, { type: "set_bonus_used", instanceId: "m", used: true }).state;
    expect(find(used, "m")).toMatchObject({ action_used: true, bonus_used: true });
    const cleared = run(used, { type: "set_action_used", instanceId: "m", used: false }).state;
    expect(find(cleared, "m")).toMatchObject({ action_used: false, bonus_used: true });
  });

  it("toggles surprise and reaction", () => {
    const s = stateOf([combatant("m")]);
    expect(find(run(s, { type: "toggle_surprised", instanceId: "m" }).state, "m").surprised).toBe(true);
    expect(find(run(s, { type: "toggle_reaction", instanceId: "m" }).state, "m").reactionUsed).toBe(true);
  });

  it("primes pools only for listed ids and clamps spending at zero", () => {
    const primed = run(stateOf([combatant("a"), combatant("b")]), { type: "prime_legendary_actions", caps: { a: 3, b: 0 } }).state;
    expect(find(primed, "a")).toMatchObject({ legendary_action_cap: 3, legendary_actions_remaining: 3 });
    expect(find(primed, "b").legendary_action_cap).toBeUndefined();
    const first = run(primed, { type: "spend_legendary_actions", instanceId: "a", cost: 2 });
    expect(first.events).toEqual([{ type: "legendary_spent", instanceId: "a", spent: 2 }]);
    const second = run(first.state, { type: "spend_legendary_actions", instanceId: "a", cost: 2 });
    expect(second.events).toEqual([{ type: "legendary_spent", instanceId: "a", spent: 1 }]);
    expect(find(second.state, "a").legendary_actions_remaining).toBe(0);
    expect(run(primed, { type: "spend_legendary_actions", instanceId: "b", cost: 1 }).events).toEqual([]);
  });

  it("records a lair action once per round", () => {
    const a = run(stateOf([combatant("m")], { round: 2 }), { type: "mark_lair_fired" }).state;
    const b = run({ ...a, round: 3 }, { type: "mark_lair_fired" }).state;
    expect(b.lairFiredRounds).toEqual([2, 3]);
    expect(run(b, { type: "mark_lair_fired" }).state.lairFiredRounds).toEqual([2, 3]);
  });
});

describe("remove_combatant", () => {
  const list = () => [combatant("a", { initiative: 20 }), combatant("b", { initiative: 10 }), combatant("c", { initiative: 5 })];

  it("shifts the cursor when someone before it leaves", () => {
    const { state } = run(stateOf(list(), { activeIndex: 2 }), { type: "remove_combatant", instanceId: "a" });
    expect(state.activeIndex).toBe(1);
    expect(state.combatants.map((c) => c.instance_id)).toEqual(["b", "c"]);
  });

  it("keeps the cursor in place when the active combatant leaves, so the next one takes the turn", () => {
    const { state } = run(stateOf(list(), { activeIndex: 1 }), { type: "remove_combatant", instanceId: "b" });
    expect(state.activeIndex).toBe(1);
    expect(state.combatants[state.activeIndex].instance_id).toBe("c");
  });

  // Bug: the successor got the turn without starting it, so its action, bonus action, reaction and movement stayed
  // spent from the round before and its start-of-turn effects never fired.
  it("starts the next creature's turn when the active one leaves from the middle of the order", () => {
    const spent = { action_used: true, bonus_used: true, reactionUsed: true, movement_used: 30 };
    const stun: AppliedCondition = { name: "Stunned", ends: { kind: "turn", at: "start", of: "self" } };
    const start = stateOf(
      [combatant("a", { initiative: 20 }), combatant("b", { initiative: 10 }), combatant("c", { initiative: 5, conditions: [stun], ...spent })],
      { activeIndex: 1 },
    );
    const { state, events } = run(start, { type: "remove_combatant", instanceId: "b" });
    // Hand-worked: order is now [a, c]; b was at index 1, so c (index 1) is next and the round does not change.
    expect(state.activeIndex).toBe(1);
    expect(state.round).toBe(1);
    expect(events.filter((e) => e.type === "turn_started")).toEqual([{ type: "turn_started", instanceId: "c" }]);
    expect(find(state, "c")).toMatchObject({ action_used: false, bonus_used: false, reactionUsed: false, movement_used: 0 });
    expect(find(state, "c").conditions).toEqual([]);
    expect(events.some((e) => e.type === "turn_ended")).toBe(false);
  });

  // Bug: when the last creature in the order left, the pointer fell back to the one before it, who then acted twice.
  it("wraps to the top of the order and opens a new round when the active creature was the last", () => {
    const { state, events } = run(stateOf(list(), { activeIndex: 2 }), { type: "remove_combatant", instanceId: "c" });
    // Hand-worked: c was last, so the turn passes to a (index 0) and round 1 becomes round 2.
    expect(state.activeIndex).toBe(0);
    expect(state.round).toBe(2);
    expect(events.filter((e) => e.type === "round_started")).toEqual([{ type: "round_started", round: 2 }]);
    expect(events.filter((e) => e.type === "turn_started")).toEqual([{ type: "turn_started", instanceId: "a" }]);
  });

  it("changes no turn when a creature other than the active one leaves", () => {
    const { events } = run(stateOf(list(), { activeIndex: 0 }), { type: "remove_combatant", instanceId: "c" });
    expect(events.some((e) => e.type === "turn_started")).toBe(false);
  });

  it("ignores unknown ids", () => {
    const start = stateOf(list());
    expect(run(start, { type: "remove_combatant", instanceId: "zz" }).state).toEqual(start);
  });
});

describe("set_death_saves", () => {
  const set = (c: ReturnType<typeof pc>, successes: number, failures: number) =>
    run(stateOf([c]), { type: "set_death_saves", instanceId: c.instance_id, successes, failures });

  // Bug: no way to record a death save the player rolled in real dice.
  it("records the tally the DM entered and writes it to the sheet", () => {
    const { state, events } = set(pc("p-1", { hp: 0 }), 2, 1);
    expect(find(state, "p-1").death_saves).toEqual({ successes: 2, failures: 1 });
    expect(events.find((e) => e.type === "player_persist")).toMatchObject({ patch: { death_save_successes: 2, death_save_failures: 1 } });
  });

  // Bug: an out-of-range tally (a 9) made dyingStatus read an impossible state.
  it("clamps each tally to 0..3, and three failures read as dead", () => {
    const { state } = set(pc("p-1", { hp: 0 }), -4, 9);
    expect(find(state, "p-1").death_saves).toEqual({ successes: 0, failures: 3 });
    expect(dyingStatus(find(state, "p-1").hp, find(state, "p-1").death_saves)).toBe("dead");
  });

  it("three successes read as stable", () => {
    const { state } = set(pc("p-1", { hp: 0 }), 3, 0);
    expect(dyingStatus(find(state, "p-1").hp, find(state, "p-1").death_saves)).toBe("stable");
  });

  // Bug: saves written to a conscious character would survive into its next drop.
  it("refuses a creature above 0 HP", () => {
    const start = stateOf([pc("p-1", { hp: 5 })]);
    const { state, events } = run(start, { type: "set_death_saves", instanceId: "p-1", successes: 2, failures: 2 });
    expect(find(state, "p-1").death_saves).toEqual({ successes: 0, failures: 0 });
    expect(types(events)).not.toContain("player_persist");
  });

  // Bug: a monster or companion at 0 HP took a tally, which then read as a death-saving hero.
  it("refuses a creature that is not a party member, even at 0 HP", () => {
    const monster = combatant("m-1", { hp: 0 });
    const { state, events } = run(stateOf([monster]), { type: "set_death_saves", instanceId: "m-1", successes: 1, failures: 2 });
    expect(find(state, "m-1").death_saves).toEqual({ successes: 0, failures: 0 });
    expect(types(events)).not.toContain("player_persist");
  });

  // Bug: re-ticking the same tally wrote the sheet again for nothing.
  it("writes nothing to the sheet when the tally does not change", () => {
    const { events } = set(pc("p-1", { hp: 0, death_saves: { successes: 2, failures: 1 } }), 2, 1);
    expect(types(events)).not.toContain("player_persist");
  });

  // Bug: the ingest compares the row to sheet_death_saves; moving it would make the next sync re-ingest the old row over the DM's entry.
  it("leaves sheet_death_saves, the ingest's last-seen row value, alone", () => {
    const { state } = set(pc("p-1", { hp: 0, sheet_death_saves: { successes: 0, failures: 0 } }), 1, 2);
    expect(find(state, "p-1").sheet_death_saves).toEqual({ successes: 0, failures: 0 });
  });
});

describe("set_initiative on a running fight", () => {
  const trio = () => [combatant("a", { initiative: 15 }), combatant("b", { initiative: 12 }), combatant("c", { initiative: 8 })];

  // Bug: the order re-sorted but the pointer stayed on index 1, which named a different creature.
  it("keeps the acting creature acting when another creature's initiative moves it in the order", () => {
    const { state } = run(stateOf(trio(), { activeIndex: 1 }), { type: "set_initiative", instanceId: "a", value: 5 });
    // Hand-worked: order is now [b 12, c 8, a 5]; b, who was acting, is at index 0.
    expect(state.activeIndex).toBe(0);
  });

  it("keeps the acting creature acting when its own initiative changes", () => {
    const { state } = run(stateOf(trio(), { activeIndex: 1 }), { type: "set_initiative", instanceId: "b", value: 20 });
    // Hand-worked: order is now [b 20, a 15, c 8]; b is still the acting creature, at index 0.
    expect(state.activeIndex).toBe(0);
  });

  it("starts no turn and moves no pointer before the fight has started", () => {
    const { state, events } = run(stateOf(trio(), { activeIndex: 1, started: false }), { type: "set_initiative", instanceId: "a", value: 5 });
    expect(state.activeIndex).toBe(1);
    expect(events).toEqual([]);
  });
});

describe("an incapacitating condition ends concentration (SRD 5.1 \"Concentration\")", () => {
  const hold: AppliedCondition = { name: "Paralyzed", source: { id: "mage", spell: "Hold Person", concentration: true } };
  const spell = { spellId: null, spellName: "Hold Person", castAtLevel: 2, startedRound: 1, appliedEffectIds: [] };
  const roster = () => [combatant("mage", { concentration: spell, initiative: 20 }), combatant("t", { conditions: [hold], initiative: 10 })];

  // Bug: only dropping to 0 hp or a deliberate end_concentration ended it, so a stunned caster still held the spell.
  it("apply_condition of Paralyzed on the caster ends what it holds on others and clears its own record", () => {
    const { state, events } = run(stateOf(roster()), { type: "apply_condition", instanceId: "mage", condition: { name: "Paralyzed" } });
    expect(find(state, "t").conditions).toEqual([]);
    expect(find(state, "mage").concentration).toBeNull();
    expect(events).toContainEqual({ type: "condition_ended", instanceId: "t", name: "Paralyzed", reason: "concentration" });
  });

  it("set_conditions that includes Stunned ends it too", () => {
    const { state } = run(stateOf(roster()), { type: "set_conditions", instanceId: "mage", conditions: [{ name: "Stunned" }] });
    expect(find(state, "t").conditions).toEqual([]);
    expect(find(state, "mage").concentration).toBeNull();
  });

  it("ends a held spell that sits on nobody (the caster's own record only)", () => {
    const { state } = run(stateOf([combatant("mage", { concentration: spell })]), { type: "apply_condition", instanceId: "mage", condition: { name: "Unconscious" } });
    expect(find(state, "mage").concentration).toBeNull();
  });

  it("a condition that does not incapacitate leaves concentration alone", () => {
    const { state } = run(stateOf(roster()), { type: "apply_condition", instanceId: "mage", condition: { name: "Poisoned" } });
    expect(find(state, "t").conditions).toEqual([hold]);
    expect(find(state, "mage").concentration).toEqual(spell);
  });

  // A party member's own record lives on the sheet: only what it holds on others ends here.
  it("ends what a party member holds on others without writing a concentration field", () => {
    const state0 = stateOf([pc("mage", { initiative: 20 }), combatant("t", { conditions: [hold], initiative: 10 })]);
    const { state } = run(state0, { type: "apply_condition", instanceId: "mage", condition: { name: "Paralyzed" } });
    expect(find(state, "t").conditions).toEqual([]);
    expect(find(state, "mage").concentration).toBeUndefined();
  });
});

describe("purity", () => {
  it("never mutates the input (deep-frozen) for any HP, turn or condition command", () => {
    const start = deepFreeze(
      stateOf([
        pc("p-1", { initiative: 20, surprised: true, hp: 6 }),
        combatant("m", { initiative: 5, legendary_action_cap: 3, legendary_actions_remaining: 1, wildshape: undefined }),
      ]),
    );
    const commands: EncounterTurnCommand[] = [
      { type: "next_turn" },
      { type: "prev_turn" },
      { type: "adjust_hp", instanceId: "p-1", delta: -9 },
      { type: "set_hp", instanceId: "p-1", value: 0 },
      { type: "set_max_hp", instanceId: "m", value: 3 },
      { type: "apply_condition", instanceId: "p-1", condition: { name: "Prone" } },
      { type: "spend_legendary_actions", instanceId: "m", cost: 1 },
      { type: "mark_lair_fired" },
      { type: "reshuffle_initiative" },
    ];
    for (const command of commands) expect(() => reduceEncounterTurn(start, command)).not.toThrow();
  });

  it("returns the same state object when nothing happens", () => {
    const start = stateOf([combatant("m")]);
    expect(reduceEncounterTurn(start, { type: "set_hp", instanceId: "zz", value: 1 }).state).toBe(start);
  });
});

describe("limited abilities", () => {
  const breath = { recharge: { min: 5, max: 6 } };
  const entry = (name: string, structured: Record<string, unknown>): StatBlockEntry => ({
    name,
    description: "",
    structured: { kind: "other", source: "manual", ...structured },
  });

  it("use_action counts uses and keeps the limit on the combatant", () => {
    const s = stateOf([combatant("a")]);
    const first = run(s, { type: "use_action", instanceId: "a", action: "Fire Breath", limit: breath });
    expect(find(first.state, "a").action_uses).toEqual({ "Fire Breath": { used: 1, recharge: { min: 5, max: 6 } } });
    const second = run(first.state, { type: "use_action", instanceId: "a", action: "Fire Breath", limit: breath });
    expect(find(second.state, "a").action_uses?.["Fire Breath"].used).toBe(2);
  });

  it("restore_action clears the count and ignores unknown abilities", () => {
    const used = run(stateOf([combatant("a")]), { type: "use_action", instanceId: "a", action: "Bolt", limit: { per_day: 3 } });
    const restored = run(used.state, { type: "restore_action", instanceId: "a", action: "Bolt" });
    expect(find(restored.state, "a").action_uses?.Bolt).toEqual({ used: 0, per_day: 3 });
    const nothing = run(used.state, { type: "restore_action", instanceId: "a", action: "Nope" });
    expect(nothing.events).toEqual([]);
  });

  it("rolls a d6 for a spent recharge at the start of its owner's turn, after turn_started", () => {
    const spent = combatant("b", { initiative: 5, action_uses: { "Fire Breath": { used: 1, ...breath } } });
    const s = stateOf([combatant("a", { initiative: 20 }), spent], { activeIndex: 0 });
    const hit = run(s, { type: "next_turn" }, { rollD6: () => 5 });
    expect(hit.events).toEqual([
      { type: "turn_ended", instanceId: "a" },
      { type: "turn_started", instanceId: "b" },
      { type: "action_recharged", instanceId: "b", action: "Fire Breath", roll: 5 },
      { type: "check_events", reason: "turn" },
    ]);
    expect(find(hit.state, "b").action_uses?.["Fire Breath"].used).toBe(0);

    const miss = run(s, { type: "next_turn" }, { rollD6: () => 4 });
    expect(types(miss.events)).toContain("recharge_failed");
    expect(find(miss.state, "b").action_uses?.["Fire Breath"].used).toBe(1);
  });

  it("does not roll for abilities that are not spent, per-day abilities, or on start_combat", () => {
    const rolls: number[] = [];
    const rollD6 = () => (rolls.push(1), 1);
    const ready = combatant("b", { initiative: 5, action_uses: { "Fire Breath": { used: 0, ...breath }, Bolt: { used: 3, per_day: 3 } } });
    const s = stateOf([combatant("a", { initiative: 20 }), ready]);
    run(s, { type: "next_turn" }, { rollD6 });
    const top = combatant("c", { initiative: 30, action_uses: { X: { used: 1, ...breath } } });
    run(stateOf([top], { started: false }), { type: "start_combat" }, { rollD6 });
    expect(rolls).toEqual([]);
  });

  it("recharges on the reshuffle branch too", () => {
    const spent = combatant("a", { initiative: 20, action_uses: { X: { used: 1, ...breath } } });
    const { events } = run(
      stateOf([spent], { randomizeInitiativeEachRound: true }),
      { type: "next_turn" },
      { rollD20: () => 10, rollD6: () => 6 },
    );
    expect(types(events)).toEqual(["turn_ended", "round_started", "turn_started", "action_recharged", "check_events"]);
  });

  it("actionAvailability reads recharge and per-day state", () => {
    const fire = entry("Fire Breath", breath.recharge ? { recharge: breath.recharge } : {});
    const bolt = entry("Bolt", { uses: { count: 3, per: "day" } });
    const plain = entry("Bite", {});
    const c = combatant("a", {
      action_uses: { "actions/Fire Breath": { used: 1, ...breath }, "actions/Bolt": { used: 2, per_day: 3 } },
    });
    expect(actionAvailability(c, fire, "actions")).toEqual({ available: false, label: "Recharge 5–6 · spent" });
    expect(actionAvailability(combatant("z"), fire, "actions")).toEqual({ available: true, label: "Recharge 5–6" });
    expect(actionAvailability(c, bolt, "actions")).toEqual({ available: true, label: "1/3 left" });
    expect(
      actionAvailability(combatant("z", { action_uses: { "actions/Bolt": { used: 3, per_day: 3 } } }), bolt, "actions"),
    ).toEqual({ available: false, label: "0/3 left" });
    expect(actionAvailability(c, plain, "actions")).toEqual({ available: true, label: null });
    expect(actionLimit(bolt)).toEqual({ per_day: 3 });
    expect(actionLimit(fire)).toEqual({ recharge: { min: 5, max: 6 } });
  });

  it("keeps one tally per list, so a Tail Attack in Actions and in Legendary Actions do not collide", () => {
    const tail = entry("Tail Attack", { recharge: breath.recharge });
    expect(actionUseKey("actions", tail)).toBe("actions/Tail Attack");
    expect(actionUseKey("legendary_actions", tail)).toBe("legendary_actions/Tail Attack");
    const c = combatant("a", { action_uses: { [actionUseKey("actions", tail)]: { used: 1, ...breath } } });
    expect(actionAvailability(c, tail, "actions").available).toBe(false);
    expect(actionAvailability(c, tail, "legendary_actions").available).toBe(true);
  });
});

describe("condition durations in the turn flow", () => {
  const holdPerson: AppliedCondition = {
    name: "Paralyzed",
    source: { id: "caster", spell: "Hold Person", concentration: true },
    ends: { kind: "save", ability: "wis", dc: 15, at: "end" },
  };
  const ended = (events: EncounterTurnEvent[]) => events.filter((e) => e.type === "condition_ended");

  it("a save-ends condition falls due at the end of its bearer's turn and a successful save removes it", () => {
    const start = stateOf([combatant("m", { initiative: 20, conditions: [holdPerson] }), combatant("o", { initiative: 5 })]);
    const turn = run(start, { type: "next_turn" });
    expect(turn.events).toContainEqual({ type: "condition_save_due", instanceId: "m", name: "Paralyzed", ability: "wis", dc: 15 });
    expect(find(turn.state, "m").conditions[0]).toMatchObject({ due: { save: true } });
    const failed = run(turn.state, { type: "resolve_condition_save", instanceId: "m", name: "Paralyzed", success: false });
    expect(find(failed.state, "m").conditions).toEqual([holdPerson]);
    const saved = run(turn.state, { type: "resolve_condition_save", instanceId: "m", name: "Paralyzed", success: true });
    expect(find(saved.state, "m").conditions).toEqual([]);
    expect(saved.events).toContainEqual({ type: "condition_ended", instanceId: "m", name: "Paralyzed", reason: "saved" });
  });

  it("until the end of the source's next turn: survives the turn it was applied in, expires at the end of the next", () => {
    const start = stateOf([combatant("s", { initiative: 20 }), combatant("t", { initiative: 10 })]);
    const applied = run(start, {
      type: "apply_condition",
      instanceId: "t",
      condition: { name: "Marked", source: { id: "s" }, ends: { kind: "turn", at: "end", of: "source" } },
    });
    const first = run(applied.state, { type: "next_turn" }); // s's turn ends
    expect(find(first.state, "t").conditions).toHaveLength(1);
    const second = run(first.state, { type: "next_turn" }); // t's turn ends, round 2: s's turn starts and arms it
    expect(find(second.state, "t").conditions[0]).toMatchObject({ ends: { armed: true } });
    const third = run(second.state, { type: "next_turn" }); // s's turn ends
    expect(find(third.state, "t").conditions).toEqual([]);
    expect(ended(third.events)).toEqual([{ type: "condition_ended", instanceId: "t", name: "Marked", reason: "expired" }]);
  });

  it("rounds count down on the source's turns", () => {
    const start = stateOf([
      combatant("s", { initiative: 20 }),
      combatant("t", { initiative: 10, conditions: [{ name: "Blessed", source: { id: "s" }, ends: { kind: "rounds", remaining: 2 } }] }),
    ]);
    const r2 = run(run(run(start, { type: "next_turn" }).state, { type: "next_turn" }).state, { type: "next_turn" });
    expect(find(r2.state, "t").conditions[0]).toMatchObject({ ends: { remaining: 1 } });
    const r3a = run(r2.state, { type: "next_turn" });
    const r3 = run(r3a.state, { type: "next_turn" });
    expect(find(r3.state, "t").conditions).toEqual([]);
    expect(ended([...r3a.events, ...r3.events])).toHaveLength(1);
  });

  it("ongoing damage falls due at the start of the bearer's turn", () => {
    const burning: AppliedCondition = { name: "Burning", ongoing: { dice: "1d6", type: "fire", at: "start" } };
    const start = stateOf([combatant("a", { initiative: 20 }), combatant("b", { initiative: 10, conditions: [burning] })]);
    const { state, events } = run(start, { type: "next_turn" });
    expect(events).toContainEqual({ type: "ongoing_damage_due", instanceId: "b", name: "Burning", dice: "1d6", damageType: "fire" });
    expect(find(state, "b").conditions[0]).toMatchObject({ due: { damage: true } });
    const settled = run(state, { type: "settle_ongoing_damage", instanceId: "b", name: "Burning" });
    expect(find(settled.state, "b").conditions).toEqual([burning]);
  });

  it("start_combat runs the first combatant's start hooks", () => {
    const burning: AppliedCondition = { name: "Burning", ongoing: { dice: "1d6", type: "fire", at: "start" } };
    const { events } = run(stateOf([combatant("a", { conditions: [burning] })], { started: false }), { type: "start_combat" });
    expect(types(events)).toContain("ongoing_damage_due");
  });

  it("a PC's condition change from a turn edge is persisted as records", () => {
    const stun: AppliedCondition = { name: "Stunned", ends: { kind: "turn", at: "start", of: "self" } };
    const start = stateOf([combatant("m", { initiative: 20 }), pc("p-1", { initiative: 10, conditions: [stun] })]);
    const { events } = run(start, { type: "next_turn" });
    expect(events).toContainEqual({ type: "player_persist", partyMemberId: "pm-p-1", patch: { conditions: [] } });
  });

  // Bug caught: a character dropping to 0 in a fight kept concentrating on its sheet, so a spell it held on a friend (Fly) stayed on.
  it("a character dropping to 0 HP lets go of its concentration on its sheet", () => {
    const start = stateOf([pc("p-1", { hp: 5 })]);
    expect(run(start, { type: "adjust_hp", instanceId: "p-1", delta: -9 }).events).toContainEqual(expect.objectContaining({ type: "player_persist", patch: expect.objectContaining({ current_hp: 0, concentration: null }) }));
    expect(run(start, { type: "set_hp", instanceId: "p-1", value: 0 }).events).toContainEqual(expect.objectContaining({ type: "player_persist", patch: expect.objectContaining({ concentration: null }) }));
    expect(run(start, { type: "adjust_hp", instanceId: "p-1", delta: -2 }).events.filter((e) => e.type === "player_persist" && "concentration" in e.patch)).toEqual([]);
  });

  it("a concentrating source dropping to 0 HP ends the conditions it holds on others", () => {
    const start = stateOf([
      combatant("caster", { hp: 5, concentration: null }),
      combatant("t", { conditions: [holdPerson, { name: "Poisoned" }] }),
    ]);
    const { state, events } = run(start, { type: "adjust_hp", instanceId: "caster", delta: -9 });
    expect(find(state, "t").conditions).toEqual([{ name: "Poisoned" }]);
    expect(ended(events)).toEqual([{ type: "condition_ended", instanceId: "t", name: "Paralyzed", reason: "source_down" }]);
    const still = run(start, { type: "adjust_hp", instanceId: "caster", delta: -2 });
    expect(find(still.state, "t").conditions).toHaveLength(2);
  });

  it("end_concentration with a spell ends only that spell's conditions", () => {
    const other: AppliedCondition = { name: "Slowed", source: { id: "caster", spell: "Slow", concentration: true } };
    const start = stateOf([
      combatant("caster", { concentration: { spellId: null, spellName: "Hold Person", castAtLevel: 2, startedRound: 1, appliedEffectIds: [] } }),
      combatant("t", { conditions: [holdPerson, other] }),
    ]);
    const one = run(start, { type: "end_concentration", instanceId: "caster", spell: "Hold Person" });
    expect(find(one.state, "t").conditions).toEqual([other]);
    expect(find(one.state, "caster").concentration).toBeNull();
    const all = run(start, { type: "end_concentration", instanceId: "caster" });
    expect(find(all.state, "t").conditions).toEqual([]);
    expect(ended(all.events)).toHaveLength(2);
  });

  // #1021: a spell held on nobody (Moonbeam, or a Hold Person everyone saved against) is concentration all the same.
  // PHB 2014 ch. 10 "Concentration": taking damage calls for a save, and being incapacitated or killed ends it.
  describe("a stat-block creature holding a spell that sits on nobody", () => {
    const held = () => run(stateOf([combatant("caster", { hp: 20 }), combatant("t")]), { type: "start_concentration", instanceId: "caster", spell: "Moonbeam", castLevel: 2 }).state;

    it("is marked as holding it, and owes a save when it is hurt", () => {
      const start = held();
      expect(find(start, "caster").concentration).toMatchObject({ spellName: "Moonbeam", castAtLevel: 2 });
      const hurt = run(start, { type: "adjust_hp", instanceId: "caster", delta: -7 });
      expect(hurt.events).toContainEqual({ type: "concentration_check_due", instanceId: "caster", damage: 7 });
      // positive control: a creature holding nothing owes none
      const idle = run(stateOf([combatant("caster", { hp: 20 })]), { type: "adjust_hp", instanceId: "caster", delta: -7 });
      expect(idle.events.some((e) => e.type === "concentration_check_due")).toBe(false);
    });

    it("lets go of it when it drops to 0 hit points", () => {
      const down = run(held(), { type: "adjust_hp", instanceId: "caster", delta: -20 });
      expect(find(down.state, "caster").concentration).toBeNull();
    });

    it("leaves a party member alone: theirs is kept on the sheet", () => {
      const start = stateOf([pc("p-1", { initiative: 10 })]);
      const after = run(start, { type: "start_concentration", instanceId: "p-1", spell: "Moonbeam", castLevel: 2 });
      expect(find(after.state, "p-1").concentration).toBeUndefined();
    });
  });

  it("removing a source ends what rode on it, and persists players", () => {
    const anchored: AppliedCondition = { name: "Marked", source: { id: "caster" }, ends: { kind: "turn", at: "end", of: "source" } };
    const plain: AppliedCondition = { name: "Cursed", source: { id: "caster" } };
    const start = stateOf([combatant("caster", { initiative: 20 }), pc("p-1", { initiative: 5, conditions: [holdPerson, anchored, plain] })]);
    const { state, events } = run(start, { type: "remove_combatant", instanceId: "caster" });
    expect(find(state, "p-1").conditions).toEqual([plain]);
    expect(ended(events).map((e) => e.reason)).toEqual(["source_removed", "source_removed"]);
    expect(events).toContainEqual({ type: "player_persist", partyMemberId: "pm-p-1", patch: { conditions: [plain] } });
  });

  it("stepping back runs no hooks", () => {
    const stun: AppliedCondition = { name: "Stunned", ends: { kind: "turn", at: "start", of: "self" } };
    const start = stateOf([combatant("a", { initiative: 20 }), combatant("b", { initiative: 10, conditions: [stun] })], { activeIndex: 1 });
    const { state, events } = run(start, { type: "prev_turn" });
    expect(events).toEqual([]);
    expect(find(state, "b").conditions).toEqual([stun]);
  });
});

describe("concentration_check_due", () => {
  const held: AppliedCondition = { name: "Paralyzed", source: { id: "mage", spell: "Hold Person", concentration: true } };
  const due = (events: EncounterTurnEvent[]) => events.filter((e) => e.type === "concentration_check_due");
  const roster = (mage: Partial<RunCombatant> = {}) => [combatant("mage", mage), combatant("t", { conditions: [held] })];

  // PHB 2014 "Concentration" (damage forces a Constitution saving throw)
  it("is raised for a holder that takes damage and stays up", () => {
    const { events } = reduceEncounterTurn(stateOf(roster()), { type: "adjust_hp", instanceId: "mage", delta: -4 });
    expect(due(events)).toEqual([{ type: "concentration_check_due", instanceId: "mage", damage: 4 }]);
  });

  it("is not raised for a hit that deals no damage", () => {
    expect(due(reduceEncounterTurn(stateOf(roster()), { type: "adjust_hp", instanceId: "mage", delta: 0 }).events)).toEqual([]);
  });

  it("is not raised for healing, a non-holder, or a party member", () => {
    expect(due(reduceEncounterTurn(stateOf(roster({ hp: 5 })), { type: "adjust_hp", instanceId: "mage", delta: 3 }).events)).toEqual([]);
    expect(due(reduceEncounterTurn(stateOf(roster()), { type: "adjust_hp", instanceId: "t", delta: -3 }).events)).toEqual([]);
    const heroRoster = [pc("mage"), combatant("t", { conditions: [held] })];
    expect(due(reduceEncounterTurn(stateOf(heroRoster), { type: "adjust_hp", instanceId: "mage", delta: -3 }).events)).toEqual([]);
  });

  it("is not raised when the hit drops the holder to 0, which ends what it holds instead", () => {
    const { events } = reduceEncounterTurn(stateOf(roster()), { type: "adjust_hp", instanceId: "mage", delta: -10 });
    expect(due(events)).toEqual([]);
    expect(events).toContainEqual({ type: "condition_ended", instanceId: "t", name: "Paralyzed", reason: "source_down" });
  });
});

describe("the fight counts each creature's own turns (#1021)", () => {
  const two = () => [combatant("a", { initiative: 20 }), combatant("b", { initiative: 5 })];

  // a starts at the top (turn 1 for a), next_turn hands the turn to b (turn 1 for b), next_turn wraps to a again (turn 2 for a).
  // Bug caught: turns counted for the creature whose turn ENDED, or never for the opening turn, so damage per turn divides by the wrong count.
  it("counts the opening turn and each turn that starts, for the creature whose turn it is", () => {
    const opened = run(stateOf(two(), { started: false, round: 0 }), { type: "start_combat" }).state;
    expect(find(opened, "a").shown_deeds?.turns).toBe(1);
    expect(find(opened, "b").shown_deeds).toBeUndefined();
    const second = run(opened, { type: "next_turn" }).state;
    expect(find(second, "b").shown_deeds?.turns).toBe(1);
    expect(find(second, "a").shown_deeds?.turns).toBe(1);
    const third = run(second, { type: "next_turn" }).state;
    expect(find(third, "a").shown_deeds?.turns).toBe(2);
    expect(find(third, "b").shown_deeds?.turns).toBe(1);
  });

  // Bug caught: counting a turn wipes what the fight had seen of the creature (dealt, cast) because the deeds are rebuilt from nothing.
  it("keeps the other deeds when a turn is counted", () => {
    const deeds = { dealt: 9, turns: 1, cast: 1, ranged: 0, melee: 2 };
    const state = run(stateOf([combatant("a", { initiative: 20 }), combatant("b", { initiative: 5, shown_deeds: deeds })]), { type: "next_turn" }).state;
    expect(find(state, "b").shown_deeds).toEqual({ ...deeds, turns: 2 });
  });
});

describe("a late initiative roll, and the round each creature last had a turn (#1437)", () => {
  const party = () => [combatant("a", { initiative: 20 }), combatant("b", { initiative: 10 }), pc("h", { initiative: null })];
  const play = (from: EncounterTurnState, ...commands: EncounterTurnCommand[]) =>
    commands.reduce((s, command) => reduceEncounterTurn(s, command).state, from);
  const started = (list: RunCombatant[]) => play(stateOf(list, { started: false, round: 0 }), { type: "start_combat" });
  const acting = (s: EncounterTurnState) => sortCombatantsByInitiative(s.combatants)[s.activeIndex].instance_id;
  const next: EncounterTurnCommand = { type: "next_turn" };
  const prev: EncounterTurnCommand = { type: "prev_turn" };
  const roll = (instanceId: string, value: number): EncounterTurnCommand => ({ type: "set_initiative", instanceId, value });

  it("does not replay the round when a blank hero rolls high on their own turn", () => {
    const s = play(started(party()), next, next, roll("h", 25), next);
    expect([s.round, acting(s)]).toEqual([2, "h"]);
  });

  it("gives a hero who rolls above the current actor the next turn, then carries on down", () => {
    let s = play(started(party()), roll("h", 30), next);
    expect([s.round, acting(s)]).toEqual([1, "h"]);
    s = play(s, next);
    expect([s.round, acting(s)]).toEqual([1, "b"]);
    const last = reduceEncounterTurn(s, next);
    expect(types(last.events).filter((t) => t === "round_started")).toHaveLength(1);
    expect([last.state.round, acting(last.state)]).toEqual([2, "h"]);
  });

  it("does not lose round 1 for a hero who rolls between creatures that have acted", () => {
    const s = play(started(party()), next, roll("h", 15), next);
    expect([s.round, acting(s)]).toEqual([1, "h"]);
  });

  it("returns to the late roller after stepping back to whoever acted just before", () => {
    const late = play(started(party()), next, roll("h", 15), next);
    const back = play(late, prev);
    expect([back.round, acting(back)]).toEqual([1, "b"]);
    const again = play(back, next);
    expect([again.round, acting(again)]).toEqual([1, "h"]);
  });

  it("returns to the stepped-from creature across a round boundary", () => {
    const second = play(started(party()), next, next, next);
    expect([second.round, acting(second)]).toEqual([2, "a"]);
    const back = play(second, prev);
    expect([back.round, acting(back)]).toEqual([1, "h"]);
    const again = play(back, next);
    expect([again.round, acting(again)]).toEqual([2, "a"]);
  });

  // "n" joined during round 2 below the actor: stepping back must not hand it a turn in the round that is already over.
  it("returns to the stepped-from creature when someone joined since that round ended", () => {
    const list = [combatant("a", { initiative: 20, acted_round: 2 }), combatant("n", { initiative: 15 }), combatant("c", { initiative: 5, acted_round: 1 })];
    const s = play(stateOf(list, { round: 2 }), prev, next);
    expect([s.round, acting(s)]).toEqual([2, "a"]);
  });

  it("has nothing to step back to on the first turn of the fight", () => {
    const first = started(party());
    const back = play(first, prev, next);
    expect([back.round, acting(back)]).toEqual([1, "b"]);
  });

  it("replays nobody in a fight begun before turns were recorded", () => {
    const list = [combatant("a", { initiative: 20 }), combatant("b", { initiative: 15 }), combatant("c", { initiative: 5 })];
    const s = play(stateOf(list, { activeIndex: 1 }), roll("c", 25), next);
    expect([s.round, acting(s)]).toEqual([1, "c"]);
    const after = play(s, next);
    expect([after.round, acting(after)]).toEqual([2, "c"]);
  });

  it("forgets turns carried over from an earlier fight", () => {
    const carried = [combatant("a", { initiative: 20 }), combatant("b", { initiative: 10, acted_round: 6 })];
    const s = play(started(carried), next);
    expect([s.round, acting(s)]).toEqual([1, "b"]);
  });

  it("gives the turn to a waiting late roller when the acting creature leaves the fight", () => {
    const s = play(started(party()), next, roll("h", 15), { type: "remove_combatant", instanceId: "b" });
    expect([s.round, acting(s)]).toEqual([1, "h"]);
  });

  // #1437: the re-roll handed the turn on without ending it, so its end-of-turn effects and surprise never ran.
  it("ends the turn a re-roll takes away, and no turn when it stays where it is", () => {
    const list = [combatant("a", { initiative: 20, surprised: true }), combatant("b", { initiative: 15 })];
    const dice = [20, 10];
    const moved = reduceEncounterTurn(play(started(list)), { type: "reshuffle_initiative" }, { rollD20: () => dice.shift() as number });
    expect([types(moved.events), acting(moved.state)]).toEqual([["turn_ended", "surprise_cleared", "turn_started"], "b"]);
    expect(find(moved.state, "a").surprised).toBe(false);
    const last = play(started(list), next);
    const again = [20, 10];
    const stayed = reduceEncounterTurn(last, { type: "reshuffle_initiative" }, { rollD20: () => again.shift() as number });
    expect([types(stayed.events), acting(stayed.state)]).toEqual([[], "b"]);
  });

  it("does not hand a second turn to anyone when initiative is re-rolled mid-round", () => {
    const list = [combatant("a", { initiative: 20 }), combatant("b", { initiative: 15 }), combatant("c", { initiative: 5 })];
    const midRound = play(started(list), next);
    const dice = [20, 10, 5];
    const s = reduceEncounterTurn(midRound, { type: "reshuffle_initiative" }, { rollD20: () => dice.shift() as number }).state;
    expect([s.round, acting(s)]).toEqual([1, "c"]);
    const all = play(started(list), next, next);
    const stays = [20, 10, 5];
    const t = reduceEncounterTurn(all, { type: "reshuffle_initiative" }, { rollD20: () => stays.shift() as number }).state;
    expect([t.round, acting(t)]).toEqual([1, "c"]);
  });
});

describe("canStepBack", () => {
  const trio = () => [combatant("a", { initiative: 18 }), combatant("b", { initiative: 12 }), combatant("c", { initiative: 5 })];

  // Bug: Previous turn looked live on the very first turn and did nothing when pressed.
  it("is false on the first turn of the fight and true once a turn has passed or a round has", () => {
    expect(canStepBack(stateOf(trio(), { round: 1, activeIndex: 0 }))).toBe(false);
    expect(canStepBack(stateOf(trio(), { round: 1, activeIndex: 1 }))).toBe(true);
    expect(canStepBack(stateOf(trio(), { round: 2, activeIndex: 0 }))).toBe(true);
  });

  // Bug: testing `activeIndex === 0` disabled Previous for a late roller who tops the order but acts after others.
  it("is true for a late roller at the top of the order after others have acted", () => {
    const late = [combatant("late", { initiative: 20 }), combatant("a", { initiative: 18, acted_round: 1 }), combatant("b", { initiative: 12 })];
    expect(canStepBack(stateOf(late, { round: 1, activeIndex: 0 }))).toBe(true);
  });

  it("agrees with the reducer: stepping back changes the state exactly when it says it can", () => {
    for (const state of [stateOf(trio()), stateOf(trio(), { activeIndex: 2 }), stateOf(trio(), { round: 4 })]) {
      const moved = reduceEncounterTurn(state, { type: "prev_turn" }).state !== state;
      expect(canStepBack(state)).toBe(moved);
    }
  });
});
