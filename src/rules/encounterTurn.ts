import type { ActionUse, RunCombatant, WildshapeState } from "../types/encounter.types.ts";
import type { MonsterSize } from "../types/monster.types.ts";
import type { AppliedCondition, TurnEdge } from "../types/condition.types.ts";
import type { StatBlockEntry } from "../types/statBlock.types.ts";
import type { StatBlockListKey } from "./statBlock/parseAction.ts";
import { rechargeSucceeds } from "./combat/recharge.ts";
import { rollDie } from "../lib/dice/dice.ts";
import type { PartyMemberUpdate } from "../types/party.types.ts";
import { sortCombatantsByInitiative } from "./combatantSort.ts";
import { applyDamage, applyHealing, betterTempHp, formHpPools } from "./hitPoints.ts";
import { combatantHpMax, ownPools } from "./hpMax.ts";
import { damageOutcome, healingOutcome, UNCONSCIOUS, type DyingOutcome } from "./dying.ts";
import { hasCondition, isIncapacitated, sameConditions, withCondition, withoutCondition } from "./conditions.ts";
import {
  conditionsAtTurnEdge,
  endSourcedConditions,
  holdsConcentration,
  type ConditionEvent,
  type ConditionPassResult,
} from "./conditionDurations.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { rollAllInitiativeValues } from "./encounterCombatLogic.ts";
import { withFightEffects } from "./fight/fightEffects.ts";
import { findFirstActiveIndex, hasActed, nextTurnIndex, recordTurns, takesTurns } from "./turnOrder.ts";
import { addDeeds } from "./fight/tactics/shownThreat.ts";

/**
 * The encounter turn state machine, as a pure reducer.
 *
 * `(state, command) -> { state, events }`: no Vue, no Pinia, no DOM, no clock.
 * The Pinia store (`stores/encounterRun`) is a thin shell that feeds it
 * commands; a test, a server function or an AI DM can drive a turn through the
 * same code. Turn boundaries are explicit events (`turn_ended`, `turn_started`,
 * `round_started`) so rules that hang off them have one place to hook: condition
 * durations (#1018, `rules/conditionDurations`) run at every `turn_ended` and
 * `turn_started` this reducer raises, and surface what they ended or what the
 * DM now owes a roll for as `condition_*` / `ongoing_damage_due` events.
 *
 * The input state is never mutated. Combatants a command touches are replaced
 * by fresh objects; everything else is shared with the input.
 */

/** Everything the reducer owns. Plain JSON-serialisable data. */
export interface EncounterTurnState {
  combatants: RunCombatant[];
  round: number;
  /** Index into the initiative-sorted order (`sortCombatantsByInitiative`). */
  activeIndex: number;
  /** True once initiative is locked and combat is running. */
  started: boolean;
  /** "Random Initiative Each Round" optional rule. */
  randomizeInitiativeEachRound: boolean;
  /** The table's edition: which condition rules (Exhaustion, check disadvantage) a re-rolled initiative follows. */
  ruleset: RulesetKey;
  lairEnabled: boolean;
  /** instance_id of the combatant whose stat_block.lair_actions fire at init 20. */
  lairOwnerInstanceId: string | null;
  /** Rounds in which a lair action has already been used. */
  lairFiredRounds: number[];
}

export type EncounterTurnCommand =
  | { type: "start_combat" }
  | { type: "next_turn" }
  | { type: "prev_turn" }
  | { type: "reshuffle_initiative" }
  /** null blanks it; a rolled or typed value sets it. In a running fight the pointer follows the creature that was acting, so the turn stays with it however the order re-sorts. */
  | { type: "set_initiative"; instanceId: string; value: number | null }
  | { type: "adjust_hp"; instanceId: string; delta: number; critical?: boolean }
  | { type: "set_hp"; instanceId: string; value: number }
  | { type: "set_max_hp"; instanceId: string; value: number }
  | { type: "set_temp_hp"; instanceId: string; value: number }
  /** A freshly applied condition owes nothing yet: `armed` and `due` are dropped. An edit keeps what still applies (`settledRecord`). */
  | { type: "apply_condition"; instanceId: string; condition: AppliedCondition }
  | { type: "remove_condition"; instanceId: string; name: string }
  /** Replaces the whole list (exhaustion levels). */
  | { type: "set_conditions"; instanceId: string; conditions: AppliedCondition[] }
  /** The DM's roll for a "save ends" condition: success ends it, failure clears the debt until the next edge. */
  | { type: "resolve_condition_save"; instanceId: string; name: string; success: boolean }
  /** The damage itself is applied by the caller through `adjust_hp` first; this clears the debt. */
  | { type: "settle_ongoing_damage"; instanceId: string; name: string }
  /** Concentration broke: ends what this combatant's concentration was holding on others. */
  | { type: "end_concentration"; instanceId: string; spell?: string }
  /**
   * A stat-block creature began concentrating on a spell it cast (#1021). Written by the cast itself, whether or not the
   * spell put a condition on anyone: a damage-only one (Moonbeam) or one every target saved against is still held.
   * A party member's concentration lives on `party_members`, so this leaves one alone.
   */
  | { type: "start_concentration"; instanceId: string; spell: string; castLevel: number }
  | { type: "enter_wildshape"; instanceId: string; form: WildshapeState; wildshapesUsed: number; tempHp?: number }
  | { type: "revert_wildshape"; instanceId: string }
  /** The DM's Enlarge/Reduce (or any resize) for this fight; null puts the creature back to its own size. */
  | { type: "set_size_override"; instanceId: string; size: MonsterSize | null }
  | { type: "toggle_surprised"; instanceId: string }
  | { type: "toggle_reaction"; instanceId: string }
  /** Idempotent, unlike `toggle_reaction`: a retry or a second caller leaves the Reaction spent (or ready) as asked. */
  | { type: "set_reaction_used"; instanceId: string; used: boolean }
  /** The active token moved `feet` this turn (#1125 decision 11); adds to what the turn has used. */
  | { type: "record_move"; instanceId: string; feet: number }
  /** Takes `feet` back off the turn's movement (Back to start, Ctrl Z). Never goes below nothing moved. */
  | { type: "undo_move"; instanceId: string; feet: number }
  | { type: "set_action_used"; instanceId: string; used: boolean }
  | { type: "set_bonus_used"; instanceId: string; used: boolean }
  /** caps: instance_id -> legendary action cap. Missing entries get no pool. */
  | { type: "prime_legendary_actions"; caps: Record<string, number> }
  | { type: "spend_legendary_actions"; instanceId: string; cost: number }
  | { type: "mark_lair_fired" }
  | { type: "set_boss_mechanics"; lairEnabled: boolean; lairOwnerInstanceId: string | null }
  | { type: "remove_combatant"; instanceId: string }
  /** The DM records the death saves a player rolled in real dice. Each tally is clamped to 0..3; refused (no change) while the creature is above 0 HP or is not a party member. */
  | { type: "set_death_saves"; instanceId: string; successes: number; failures: number }
  /** Marks one use of a limited ability. `limit` is copied onto the combatant so the reducer knows what recharges. */
  | { type: "use_action"; instanceId: string; action: string; limit: ActionLimit }
  /** DM override: the ability is available again (clears its use count). */
  | { type: "restore_action"; instanceId: string; action: string };

/** What limits an ability, read from its stat-block entry (`actionLimit`). */
export interface ActionLimit {
  recharge?: { min: number; max: number };
  per_day?: number;
}

export type EncounterTurnEvent =
  /** The combatant whose turn just ended. Always emitted BEFORE the next turn starts. */
  | { type: "turn_ended"; instanceId: string }
  | { type: "surprise_cleared"; instanceId: string }
  /** A new round began (round 1 on `start_combat`, or the wrap past the last combatant). */
  | { type: "round_started"; round: number }
  | { type: "turn_started"; instanceId: string }
  /** A player-combatant change the caller must write to party_members. */
  | { type: "player_persist"; partyMemberId: string; patch: PartyMemberUpdate }
  /** What an HP change did to a death-saving combatant. Emitted only when there is one. */
  | { type: "dying_outcome"; instanceId: string; outcome: DyingOutcome }
  | { type: "legendary_spent"; instanceId: string; spent: number }
  /** A spent recharge ability came back on this d6 at the start of its owner's turn. */
  | { type: "action_recharged"; instanceId: string; action: string; roll: number }
  /** A spent recharge ability stayed spent on this d6. */
  | { type: "recharge_failed"; instanceId: string; action: string; roll: number }
  /** The caller should evaluate event triggers now (round or HP just changed). */
  | { type: "check_events"; reason: "turn" | "hp" }
  /** A condition ended, and why. */
  | Extract<ConditionEvent, { type: "condition_ended" }>
  /** The bearer owes a repeat save against a condition. */
  | Extract<ConditionEvent, { type: "condition_save_due" }>
  /** The bearer takes a condition's ongoing damage. */
  | Extract<ConditionEvent, { type: "ongoing_damage_due" }>
  /** A stat-block combatant holding concentration conditions on others took `damage` and is still up: it owes a Constitution save. */
  | { type: "concentration_check_due"; instanceId: string; damage: number };

export interface EncounterTurnDeps {
  /** Injected d20 for the per-round initiative reshuffle. Defaults to `rollDie(20)`. */
  rollD20?: () => number;
  /** Injected d6 for recharge rolls. Defaults to `rollDie(6)`. */
  rollD6?: () => number;
}

export interface EncounterTurnResult {
  state: EncounterTurnState;
  events: EncounterTurnEvent[];
}

// ── helpers ──────────────────────────────────────────────────────────────────

/** A working copy of a combatant, with every nested value a command may touch
 *  copied too, so mutating it can never reach the input state. Conditions are
 *  immutable records (they are replaced, never edited), so a shallow copy of the
 *  array is enough. */
function draft(c: RunCombatant): RunCombatant {
  const copy: RunCombatant = { ...c, conditions: [...c.conditions], death_saves: { ...c.death_saves } };
  if (c.wildshape) copy.wildshape = { ...c.wildshape };
  if (c.action_uses) {
    copy.action_uses = Object.fromEntries(
      Object.entries(c.action_uses).map(([name, use]) => [name, { ...use, recharge: use.recharge && { ...use.recharge } }]),
    );
  }
  return copy;
}

function replaceCombatant(list: readonly RunCombatant[], next: RunCombatant): RunCombatant[] {
  return list.map((c) => (c.instance_id === next.instance_id ? next : c));
}

/** Write a player combatant's change to party_members (via the caller). */
function persist(events: EncounterTurnEvent[], c: RunCombatant, patch: PartyMemberUpdate) {
  if (c.type !== "player" || !c.party_member_id) return;
  events.push({ type: "player_persist", partyMemberId: c.party_member_id, patch });
}

/** Folds a condition pass into the event list: its events, and a write for every party member whose conditions changed. */
function report(result: ConditionPassResult, events: EncounterTurnEvent[]): RunCombatant[] {
  events.push(...result.events);
  for (const id of result.changed) {
    const c = result.combatants.find((x) => x.instance_id === id);
    if (c) persist(events, c, { conditions: [...c.conditions] });
  }
  return result.combatants;
}

/** Runs the condition hooks for one turn edge and reports what they did. */
function runEdge(combatants: RunCombatant[], edge: TurnEdge, instanceId: string, events: EncounterTurnEvent[]): RunCombatant[] {
  return report(conditionsAtTurnEdge(combatants, edge, instanceId), events);
}

/** A party member (not a companion or monster) is the only combatant that dies by the death-save rules. */
function usesDeathSaves(c: RunCombatant): boolean {
  return c.type === "player" && !!c.party_member_id;
}

/** The deeds with one more of its own turns started, which the fight counts (#1021). */
function turnCounted(c: RunCombatant): Pick<RunCombatant, "shown_deeds"> {
  return { shown_deeds: addDeeds(c.shown_deeds, { turns: 1 }) };
}

/** Refill the per-turn pools a combatant regains at the start of its turn
 *  (5e RAW: reaction resets, legendary actions refill; a new turn has its full speed, action and bonus action). */
function refreshTurnStart(c: RunCombatant): RunCombatant {
  // Its own turn started: the fight counts it, so damage per turn can be worked out (#1021).
  const next: RunCombatant = { ...c, reactionUsed: false, movement_used: 0, action_used: false, bonus_used: false, ...turnCounted(c) };
  if (typeof c.legendary_action_cap === "number") next.legendary_actions_remaining = c.legendary_action_cap;
  return next;
}

/**
 * Where an entry's limited-use tally is kept: the list qualifies the printed name,
 * because a stat block may print "Tail Attack" under Actions and again under
 * Legendary Actions, and those are two different abilities.
 */
export function actionUseKey(list: StatBlockListKey, entry: StatBlockEntry): string {
  return `${list}/${entry.name}`;
}

/** The printed name behind a tally key (`actionUseKey` reversed). */
export function actionUseName(key: string): string {
  const slash = key.indexOf("/");
  return slash === -1 ? key : key.slice(slash + 1);
}

/** The limit a stat-block entry puts on itself, in the shape `use_action` stores. */
export function actionLimit(entry: StatBlockEntry): ActionLimit {
  const { recharge, uses } = entry.structured;
  return { ...(recharge ? { recharge } : {}), ...(uses ? { per_day: uses.count } : {}) };
}

/**
 * Whether a combatant can use an entry now, and the short label the runner shows
 * for it. A recharge ability is spent from its first use until a d6 brings it
 * back; an N/day ability is exhausted at N uses (a fight never lasts through a
 * rest, so "per short rest" and "per long rest" are the same count here).
 * Unlimited entries are always available with no label.
 */
export function actionAvailability(
  c: RunCombatant,
  entry: StatBlockEntry,
  list: StatBlockListKey,
): { available: boolean; label: string | null } {
  return limitAvailability(c, actionUseKey(list, entry), actionLimit(entry));
}

/**
 * `actionAvailability` by tally key and limit, for a power that is not a stat-block entry (a spell the creature
 * casts, #1203). A creature with no limit is always available with no label.
 */
export function limitAvailability(
  c: RunCombatant,
  useKey: string,
  limit: ActionLimit,
): { available: boolean; label: string | null } {
  const { recharge, per_day } = limit;
  const tally = c.action_uses?.[useKey];
  const used = tally ? tally.used : 0;
  if (recharge) {
    const range = recharge.min === recharge.max ? `${recharge.min}` : `${recharge.min}\u2013${recharge.max}`;
    return used >= 1
      ? { available: false, label: `Recharge ${range} \u00b7 spent` }
      : { available: true, label: `Recharge ${range}` };
  }
  if (per_day !== undefined) {
    const left = Math.max(0, per_day - used);
    return { available: left > 0, label: `${left}/${per_day} left` };
  }
  return { available: true, label: null };
}

/**
 * Start of a combatant's turn: each spent recharge ability rolls a d6 and comes
 * back on a result inside its range (SRD "Recharge X-Y"). Emitted after
 * `turn_started`. Returns the combatant unchanged when nothing was spent.
 */
function rechargeAtTurnStart(c: RunCombatant, deps: EncounterTurnDeps, events: EncounterTurnEvent[]): RunCombatant {
  if (!c.action_uses) return c;
  const spent = Object.entries(c.action_uses).filter(([, use]) => use.recharge && use.used >= 1);
  if (spent.length === 0) return c;
  const rollD6 = deps.rollD6 ?? (() => rollDie(6));
  const uses: Record<string, ActionUse> = { ...c.action_uses };
  for (const [action, use] of spent) {
    if (!use.recharge) continue;
    const roll = rollD6();
    if (rechargeSucceeds(roll, use.recharge)) {
      uses[action] = { ...use, used: 0 };
      events.push({ type: "action_recharged", instanceId: c.instance_id, action, roll });
    } else {
      events.push({ type: "recharge_failed", instanceId: c.instance_id, action, roll });
    }
  }
  return { ...c, action_uses: uses };
}

/** A running fight with its turns on record (`recordTurns`); the input state when there is nothing to add. */
function withTurnRecord(state: EncounterTurnState): EncounterTurnState {
  if (!state.started) return state;
  const combatants = recordTurns(state.combatants, state.activeIndex, state.round);
  return combatants === state.combatants ? state : { ...state, combatants };
}

/** `c` with `round` as the last round it had a turn; `c` itself when that is already on it. */
function stamped(c: RunCombatant, round: number): RunCombatant {
  return c.acted_round === round ? c : { ...c, acted_round: round };
}

/** Re-roll everyone's initiative and hand the turn to the highest in the new order
 *  who has not acted this round (the top of it in a new round), refreshing that
 *  combatant's per-turn pools. With everyone done, the turn stays where it is. */
function reshuffle(state: EncounterTurnState, deps: EncounterTurnDeps, events: EncounterTurnEvent[]): EncounterTurnState {
  const rolled = rollAllInitiativeValues(state.combatants.map((c) => withFightEffects(c, c)), state.ruleset, deps.rollD20);
  let combatants = state.combatants.map((c) => ({ ...c, initiative: rolled.get(c.instance_id) ?? c.initiative }));
  const sorted = sortCombatantsByInitiative(combatants);
  let activeIndex = findFirstActiveIndex(sorted);
  if (state.started) {
    const step = nextTurnIndex(sorted, null, state.round);
    if (step?.wrapped) return { ...state, combatants, activeIndex: indexOfActing(state, combatants) };
    if (step) activeIndex = step.sortedIndex;
  }
  const first = sorted[activeIndex];
  if (first) {
    events.push({ type: "turn_started", instanceId: first.instance_id });
    const fresh = rechargeAtTurnStart(refreshTurnStart(first), deps, events);
    combatants = replaceCombatant(combatants, state.started ? stamped(fresh, state.round) : fresh);
    combatants = runEdge(combatants, "start", first.instance_id, events);
  }
  return { ...state, combatants, activeIndex };
}

/**
 * Adopt the result of a dying-rules calculation onto a player combatant, and
 * return only what it changed, for the write. An ordinary hit on a conscious
 * PC changes neither, and writing the runner's copy back anyway would undo a
 * condition the player toggled on their own sheet a moment earlier.
 */
function adoptDying(c: RunCombatant, saves: { successes: number; failures: number }, conditions: AppliedCondition[]): PartyMemberUpdate {
  const patch: PartyMemberUpdate = {};
  if (saves.successes !== c.death_saves.successes || saves.failures !== c.death_saves.failures) {
    patch.death_save_successes = saves.successes;
    patch.death_save_failures = saves.failures;
  }
  if (!sameConditions(c.conditions, conditions)) patch.conditions = [...conditions];
  c.death_saves = { ...saves };
  c.conditions = [...conditions];
  return patch;
}

/** Drops the beast-form overlay. Real stats were never touched, so nothing needs restoring. */
function revertForm(c: RunCombatant, events: EncounterTurnEvent[]) {
  if (!c.wildshape) return;
  c.wildshape = undefined;
  persist(events, c, { wildshape_state: null });
}

/** Surprised creatures can't act on their first turn; the flag lifts at its end (5e RAW). */
function clearSurprise(combatants: RunCombatant[], instanceId: string, events: EncounterTurnEvent[]): RunCombatant[] {
  const c = combatants.find((x) => x.instance_id === instanceId);
  if (!c?.surprised) return combatants;
  events.push({ type: "surprise_cleared", instanceId });
  return replaceCombatant(combatants, { ...c, surprised: false });
}

/** The end of `ending`'s turn: it counts as had, its end-of-turn effects run and its surprise lifts. */
function endTurn(combatants: RunCombatant[], ending: RunCombatant, round: number, events: EncounterTurnEvent[]): RunCombatant[] {
  events.push({ type: "turn_ended", instanceId: ending.instance_id });
  const had = runEdge(replaceCombatant(combatants, stamped(ending, round)), "end", ending.instance_id, events);
  return clearSurprise(had, ending.instance_id, events);
}

/** The DM's re-roll in mid-round. Where someone still waits for a turn it passes to them, so the current one ends first. */
function rerollInitiative(state: EncounterTurnState, deps: EncounterTurnDeps, events: EncounterTurnEvent[]): EncounterTurnState {
  const recorded = withTurnRecord(state);
  const sorted = sortCombatantsByInitiative(recorded.combatants);
  const ending = sorted[recorded.activeIndex];
  const waiting = recorded.started ? nextTurnIndex(sorted, null, recorded.round) : null;
  const passes = ending !== undefined && waiting !== null && !waiting.wrapped;
  const ended = passes ? { ...recorded, combatants: endTurn(recorded.combatants, ending, recorded.round, events) } : recorded;
  return reshuffle(ended, deps, events);
}

// ── per-command handlers ─────────────────────────────────────────────────────

function nextTurn(state: EncounterTurnState, deps: EncounterTurnDeps, events: EncounterTurnEvent[]): EncounterTurnState {
  const recorded = withTurnRecord(state);
  let combatants = recorded.combatants;
  const sorted = sortCombatantsByInitiative(combatants);
  const ending = sorted[state.activeIndex];
  const step = nextTurnIndex(sorted, state.activeIndex, state.round);

  // Surprise lifts even when nobody is alive to take the next turn.
  if (!step) return { ...state, combatants: ending ? clearSurprise(combatants, ending.instance_id, events) : combatants };
  if (ending) combatants = endTurn(combatants, ending, state.round, events);

  return startTurn({ ...recorded, combatants }, step, deps, events);
}

/**
 * Hands the turn to the creature `step` names and starts it: a wrap past the end of the order opens the next round
 * (and, with random initiative on, re-rolls it), then the creature's per-turn pools refresh and its start-of-turn
 * effects run. The one path both `next_turn` and the active creature leaving the fight (`remove_combatant`) take, so a
 * turn never starts any other way.
 */
function startTurn(
  state: EncounterTurnState,
  step: { sortedIndex: number; wrapped: boolean },
  deps: EncounterTurnDeps,
  events: EncounterTurnEvent[],
): EncounterTurnState {
  let next = state;
  if (step.wrapped) {
    next = { ...next, round: state.round + 1 };
    events.push({ type: "round_started", round: next.round });
    // New round: with random initiative on, re-roll and re-sort, then start
    // from the top of the new order (which also refreshes that combatant's
    // per-turn pools). Nothing below applies since the order just changed.
    if (state.randomizeInitiativeEachRound) {
      next = reshuffle(next, deps, events);
      events.push({ type: "check_events", reason: "turn" });
      return next;
    }
  }

  // At the start of each combatant's turn: refresh their reaction and
  // legendary action pool (5e RAW: reactions reset at start of YOUR turn).
  const starting = sortCombatantsByInitiative(next.combatants)[step.sortedIndex];
  if (starting) {
    events.push({ type: "turn_started", instanceId: starting.instance_id });
    const fresh = rechargeAtTurnStart(refreshTurnStart(starting), deps, events);
    let started = replaceCombatant(next.combatants, stamped(fresh, next.round));
    started = runEdge(started, "start", starting.instance_id, events);
    next = { ...next, combatants: started };
  }
  events.push({ type: "check_events", reason: "turn" });
  return { ...next, activeIndex: step.sortedIndex };
}

function lastIndexWhere(list: readonly RunCombatant[], matches: (c: RunCombatant, index: number) => boolean): number {
  return list.reduce((found, c, i) => (matches(c, i) ? i : found), -1);
}

/**
 * Hands the turn back to whoever had it before, so that `next_turn` returns to the creature stepped back from. That is
 * the lowest in the order of those who have acted this round (turns go from the top down, so that is the latest of
 * them, also when the current creature is a late roller above it). With none, it is the last of the previous round, which is over for
 * everyone once we are on its last turn. The first turn of the fight has nothing before it.
 *
 * Stepping back runs no condition hooks: it does not undo an expiry or un-arm a condition. The DM re-applies what a
 * misclick ended.
 */
function prevTurn(state: EncounterTurnState): EncounterTurnState {
  const recorded = withTurnRecord(state);
  const sorted = sortCombatantsByInitiative(recorded.combatants);
  const current = sorted[state.activeIndex];
  const earlier = lastIndexWhere(sorted, (c, i) => i !== state.activeIndex && takesTurns(c) && hasActed(c, state.round));
  if (current && earlier >= 0) {
    const combatants = replaceCombatant(recorded.combatants, stamped(current, state.round - 1));
    return { ...recorded, combatants, activeIndex: earlier };
  }
  const last = lastIndexWhere(sorted, takesTurns);
  if (last < 0 || state.round <= 1) return state;
  const round = state.round - 1;
  return { ...recorded, combatants: recorded.combatants.map((c) => stamped(c, round)), round, activeIndex: last };
}

/**
 * Whether `prev_turn` would do anything: false on the first turn of the fight, where it returns the state untouched.
 * It runs the reducer rather than restating it, so a late roller (who acts first in the round, activeIndex 0 or not)
 * and the round boundary cannot drift from what the command does.
 */
export function canStepBack(state: EncounterTurnState): boolean {
  return prevTurn(state) !== state;
}

/** What a character's sheet loses when the fight drops it to 0: its concentration, so what the spell holds on anybody (Fly on a friend) ends too. */
function downed(before: number, c: RunCombatant): PartyMemberUpdate {
  return before > 0 && c.hp <= 0 ? { concentration: null } : {};
}

function adjustHp(c: RunCombatant, delta: number, critical: boolean | undefined, ruleset: RulesetKey, events: EncounterTurnEvent[]) {
  const hpBefore = c.hp;
  // The maximum is the one the combatant was seeded with, with its own conditions on it (2014 Exhaustion 4 halves it): a heal stops there
  // and massive damage is measured against it. It is never written back.
  const pools = formHpPools(ownPools({ current_hp: c.hp, temp_hp: c.temp_hp ?? 0 }, combatantHpMax(c, ruleset)), c.wildshape);
  let outcome: DyingOutcome = null;
  let dyingPatch: PartyMemberUpdate = {};
  if (delta < 0) {
    // Temp HP absorbs first, then the beast form, then real HP (5e RAW).
    if (usesDeathSaves(c)) {
      const out = damageOutcome({ pools, saves: c.death_saves, conditions: c.conditions }, { amount: -delta, critical });
      c.temp_hp = out.temp_hp || undefined;
      c.hp = out.current_hp;
      if (out.reverted) revertForm(c, events);
      else if (c.wildshape && out.beast_hp !== null) c.wildshape.beast_hp = out.beast_hp;
      dyingPatch = adoptDying(c, out.saves, out.conditions);
      outcome = out.outcome;
    } else {
      const out = applyDamage(pools, -delta);
      c.temp_hp = out.temp_hp || undefined;
      c.hp = out.current_hp;
      if (out.reverted) revertForm(c, events);
      else if (c.wildshape && out.beast_hp !== null) c.wildshape.beast_hp = out.beast_hp;
    }
  } else if (usesDeathSaves(c)) {
    const out = healingOutcome({ pools, saves: c.death_saves, conditions: c.conditions }, delta);
    outcome = out.outcome;
    if (out.outcome !== "healing-refused-dead") {
      c.hp = out.current_hp;
      if (c.wildshape && out.beast_hp !== null) c.wildshape.beast_hp = out.beast_hp;
      dyingPatch = adoptDying(c, out.saves, out.conditions);
    }
  } else {
    const out = applyHealing(pools, delta);
    c.hp = out.current_hp;
    if (c.wildshape && out.beast_hp !== null) c.wildshape.beast_hp = out.beast_hp;
  }
  if (c.type === "player") {
    persist(events, c, {
      current_hp: c.hp,
      temp_hp: c.temp_hp ?? 0,
      wildshape_state: c.wildshape ?? null,
      ...dyingPatch,
      ...downed(hpBefore, c),
    });
  }
  if (outcome !== null) events.push({ type: "dying_outcome", instanceId: c.instance_id, outcome });
  events.push({ type: "check_events", reason: "hp" });
}

function setHp(c: RunCombatant, value: number, ruleset: RulesetKey, events: EncounterTurnEvent[]) {
  const before = c.hp;
  let dyingPatch: PartyMemberUpdate = {};
  if (c.wildshape && c.wildshape.beast_max_hp !== null) {
    c.wildshape.beast_hp = Math.min(c.wildshape.beast_max_hp, Math.max(0, value));
    if (c.wildshape.beast_hp === 0) revertForm(c, events);
  } else {
    c.hp = Math.min(combatantHpMax(c, ruleset), Math.max(0, value));
    // A 2024 form ends when the character themself reaches 0.
    if (c.wildshape && c.hp === 0) revertForm(c, events);
    if (usesDeathSaves(c)) {
      // The DM setting HP directly still follows the rules: reaching 0 puts the
      // character down, and any HP above 0 stands them up with clean saves.
      if (c.hp <= 0 && before > 0) {
        const conditions = hasCondition(c.conditions, UNCONSCIOUS)
          ? c.conditions
          : withCondition(c.conditions, { name: UNCONSCIOUS });
        dyingPatch = adoptDying(c, { successes: 0, failures: 0 }, conditions);
      } else if (c.hp > 0 && before <= 0) {
        const conditions = withoutCondition(c.conditions, UNCONSCIOUS);
        dyingPatch = adoptDying(c, { successes: 0, failures: 0 }, conditions);
      }
    }
  }
  persist(events, c, { current_hp: c.hp, wildshape_state: c.wildshape ?? null, ...dyingPatch, ...downed(before, c) });
  events.push({ type: "check_events", reason: "hp" });
}

// A combatant that was at full stays full at the new max so bumping a 2/2
// monster to 11 gives it 11/11, not 2/11. Edits the beast overlay when
// wildshaped, real max otherwise.
function setMaxHp(c: RunCombatant, value: number, events: EncounterTurnEvent[]) {
  const max = Math.max(1, Math.floor(value));
  if (c.wildshape && c.wildshape.beast_hp !== null && c.wildshape.beast_max_hp !== null) {
    const wasFull = c.wildshape.beast_hp >= c.wildshape.beast_max_hp;
    c.wildshape.beast_max_hp = max;
    c.wildshape.beast_hp = wasFull ? max : Math.min(c.wildshape.beast_hp, max);
    persist(events, c, { wildshape_state: { ...c.wildshape } });
  } else {
    // The fight's own number: a character's row keeps the stored hit dice maximum, so only the current hit points are persisted.
    const wasFull = c.hp >= c.max_hp;
    c.max_hp = max;
    c.hp = wasFull ? max : Math.min(c.hp, max);
    persist(events, c, { current_hp: c.hp });
  }
  events.push({ type: "check_events", reason: "hp" });
}

/**
 * The record `apply_condition` stores. A fresh condition owes nothing and is
 * not armed. An edit of one the creature already has keeps what the turn hooks
 * set on it, as far as it still applies: a roll owed under the same rule stays
 * owed, and an end-of-turn condition already armed for the same anchor stays
 * armed, so tidying a record mid-turn neither forgives a save nor buys a turn.
 */
function settledRecord(incoming: AppliedCondition, previous: AppliedCondition | undefined): AppliedCondition {
  const { due: _due, ...fresh } = incoming;
  const ends = fresh.ends;
  const prevEnds = previous?.ends;
  const keepArmed =
    ends?.kind === "turn" && prevEnds?.kind === "turn" && prevEnds.armed === true && prevEnds.at === ends.at && prevEnds.of === ends.of;
  const record: AppliedCondition = ends?.kind === "turn" ? { ...fresh, ends: { ...ends, armed: keepArmed } } : fresh;
  const save = previous?.due?.save === true && ends?.kind === "save";
  const damage = previous?.due?.damage === true && fresh.ongoing !== undefined;
  return save || damage ? { ...record, due: { ...(save && { save: true }), ...(damage && { damage: true }) } } : record;
}

/** Drops one debt from a condition, and the `due` key once it owes nothing. */
function clearDue(c: AppliedCondition, key: "save" | "damage"): AppliedCondition {
  const { due, ...rest } = c;
  if (!due) return c;
  const left = { ...due, [key]: undefined };
  return left.save || left.damage ? { ...rest, due: { ...(left.save && { save: true }), ...(left.damage && { damage: true }) } } : rest;
}

/**
 * A source that drops to 0 HP loses its concentration, and with it the
 * conditions that rode on it. Only the combatant's own HP counts: a beast form
 * absorbing the hit leaves `hp` where it was.
 */
function afterHpEdit(
  before: EncounterTurnState,
  after: EncounterTurnState,
  instanceId: string,
  events: EncounterTurnEvent[],
): EncounterTurnState {
  const was = before.combatants.find((c) => c.instance_id === instanceId);
  const now = after.combatants.find((c) => c.instance_id === instanceId);
  if (!was || !now || was.hp <= 0 || now.hp > 0) return after;
  const ended = report(
    endSourcedConditions(after.combatants, instanceId, "source_down", { concentrationOnly: true }),
    events,
  );
  // A stat-block creature's own record of the spell goes with it; a party member's is on `party_members` (`downed` writes it there).
  const combatants = !now.party_member_id && now.concentration
    ? replaceCombatant(ended, { ...(ended.find((c) => c.instance_id === instanceId) ?? now), concentration: null })
    : ended;
  return { ...after, combatants };
}

/**
 * A non-party holder of concentration conditions that took damage and is still
 * standing owes a concentration save (the DC is edition-dependent, so the
 * caller works it out). One check per damage instance. A hit that drops it to
 * 0 HP ends what it holds instead (`afterHpEdit`). Party members keep their
 * concentration on `party_members` and are handled elsewhere.
 */
function concentrationCheckAfterDamage(
  after: EncounterTurnState,
  instanceId: string,
  delta: number,
  events: EncounterTurnEvent[],
): EncounterTurnState {
  if (delta >= 0) return after;
  const now = after.combatants.find((c) => c.instance_id === instanceId);
  if (!now || now.party_member_id || now.hp <= 0) return after;
  // Holding a spell that sits on nobody (a damage-only one, or one every target saved against) is concentrating too.
  if (now.concentration || holdsConcentration(after.combatants, instanceId)) {
    events.push({ type: "concentration_check_due", instanceId, damage: -delta });
  }
  return after;
}

/**
 * Where the creature that was acting stands in the order once `combatants` replaces the roster. `activeIndex` is a
 * place in the initiative order, not a creature, so a changed initiative that re-sorts the order would otherwise leave
 * the pointer on whoever now sits there: the acting creature's turn lost and the next one started with no turn start.
 * The pointer follows the creature (the same rule `joinFight` applies to a newcomer, `fight/fightSpawn.ts`).
 */
function indexOfActing(before: EncounterTurnState, combatants: readonly RunCombatant[]): number {
  const acting = sortCombatantsByInitiative(before.combatants)[before.activeIndex];
  if (!acting) return before.activeIndex;
  const at = sortCombatantsByInitiative(combatants).findIndex((c) => c.instance_id === acting.instance_id);
  return at < 0 ? before.activeIndex : at;
}

/**
 * Ends what a creature's concentration holds: the conditions on others that ride on it (all of them, or one spell's),
 * and a stat-block creature's own record of the spell. A party member's own record lives on `party_members`, so a
 * combatant that has none here is left as it is. The one path `end_concentration` and an incapacitating condition share.
 */
function endHeldConcentration(
  state: EncounterTurnState,
  instanceId: string,
  spell: string | undefined,
  events: EncounterTurnEvent[],
): EncounterTurnState {
  const found = state.combatants.find((x) => x.instance_id === instanceId);
  if (!found) return state;
  const pass = endSourcedConditions(state.combatants, instanceId, "concentration", { spell, concentrationOnly: true });
  let combatants = report(pass, events);
  if (found.concentration) {
    combatants = replaceCombatant(combatants, { ...(combatants.find((x) => x.instance_id === instanceId) ?? found), concentration: null });
  }
  return { ...state, combatants };
}

/**
 * SRD 5.1 "Concentration": a creature loses concentration when it is Incapacitated (Paralyzed, Petrified, Stunned and
 * Unconscious each include it) or dies; SRD 5.2 says the same. Run after a command that changed a creature's conditions.
 */
function afterConditionEdit(after: EncounterTurnState, instanceId: string, events: EncounterTurnEvent[]): EncounterTurnState {
  const now = after.combatants.find((c) => c.instance_id === instanceId);
  if (!now || !isIncapacitated(now.conditions)) return after;
  if (!now.concentration && !holdsConcentration(after.combatants, instanceId)) return after;
  return endHeldConcentration(after, instanceId, undefined, events);
}

/** Commands that edit one combatant through a working copy. */
function editCombatant(
  state: EncounterTurnState,
  instanceId: string,
  edit: (c: RunCombatant) => void,
): EncounterTurnState {
  const found = state.combatants.find((x) => x.instance_id === instanceId);
  if (!found) return state;
  const c = draft(found);
  edit(c);
  return { ...state, combatants: replaceCombatant(state.combatants, c) };
}

/**
 * Applies one command. Returns the new state and the events it raised, in the
 * order they happened. A command that finds nothing to act on returns the
 * input state itself and no events.
 */
export function reduceEncounterTurn(
  state: EncounterTurnState,
  command: EncounterTurnCommand,
  deps: EncounterTurnDeps = {},
): EncounterTurnResult {
  const events: EncounterTurnEvent[] = [];
  const done = (next: EncounterTurnState): EncounterTurnResult => ({ state: next, events });

  switch (command.type) {
    case "start_combat": {
      // Combat starts even if someone never got an initiative: they sort to the
      // end of the order and can be typed in there.
      // The first in the order who takes turns: a creature already down does not open the fight.
      // Turns on record from an earlier fight (a carried-over follower) are dropped: nobody has acted yet.
      const combatants = state.combatants.map((c) => {
        if (c.acted_round === undefined) return c;
        const { acted_round: _earlier, ...rest } = c;
        return rest;
      });
      const sortedAtStart = sortCombatantsByInitiative(combatants);
      const next: EncounterTurnState = { ...state, combatants, started: true, activeIndex: findFirstActiveIndex(sortedAtStart), round: 1 };
      events.push({ type: "round_started", round: 1 });
      const first = sortedAtStart[next.activeIndex];
      if (first) {
        events.push({ type: "turn_started", instanceId: first.instance_id });
        next.combatants = replaceCombatant(next.combatants, { ...first, ...turnCounted(first), acted_round: 1 });
        next.combatants = runEdge(next.combatants, "start", first.instance_id, events);
      }
      // An event set for round 1 comes up now, not after the first turn.
      events.push({ type: "check_events", reason: "turn" });
      return done(next);
    }
    case "next_turn":
      return done(nextTurn(state, deps, events));
    case "prev_turn":
      return done(prevTurn(state));
    case "reshuffle_initiative":
      return done(rerollInitiative(state, deps, events));
    case "set_initiative": {
      // The turns go on record before the order changes under them.
      const before = withTurnRecord(state);
      const edited = editCombatant(before, command.instanceId, (c) => {
        c.initiative = command.value;
      });
      if (edited === before) return done(state);
      return done(state.started ? { ...edited, activeIndex: indexOfActing(before, edited.combatants) } : edited);
    }
    case "adjust_hp":
      return done(
        concentrationCheckAfterDamage(
          afterHpEdit(state, editCombatant(state, command.instanceId, (c) => adjustHp(c, command.delta, command.critical, state.ruleset, events)), command.instanceId, events),
          command.instanceId,
          command.delta,
          events,
        ),
      );
    case "set_hp":
      return done(afterHpEdit(state, editCombatant(state, command.instanceId, (c) => setHp(c, command.value, state.ruleset, events)), command.instanceId, events));
    case "set_max_hp":
      return done(editCombatant(state, command.instanceId, (c) => setMaxHp(c, command.value, events)));
    case "set_temp_hp":
      return done(editCombatant(state, command.instanceId, (c) => {
        // Temp HP doesn't stack — take the higher value
        c.temp_hp = betterTempHp(c.temp_hp ?? 0, command.value) || undefined;
        persist(events, c, { temp_hp: c.temp_hp ?? 0 });
      }));
    case "apply_condition":
      return done(afterConditionEdit(editCombatant(state, command.instanceId, (c) => {
        const previous = c.conditions.find((x) => x.name === command.condition.name);
        c.conditions = withCondition(c.conditions, settledRecord(command.condition, previous));
        persist(events, c, { conditions: [...c.conditions] });
      }), command.instanceId, events));
    case "remove_condition":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.conditions = withoutCondition(c.conditions, command.name);
        persist(events, c, { conditions: [...c.conditions] });
      }));
    case "set_conditions":
      return done(afterConditionEdit(editCombatant(state, command.instanceId, (c) => {
        c.conditions = [...command.conditions];
        persist(events, c, { conditions: [...c.conditions] });
      }), command.instanceId, events));
    case "resolve_condition_save":
      return done(editCombatant(state, command.instanceId, (c) => {
        const found = c.conditions.find((x) => x.name === command.name);
        if (!found) return;
        if (command.success) {
          c.conditions = withoutCondition(c.conditions, command.name);
          events.push({ type: "condition_ended", instanceId: c.instance_id, name: command.name, reason: "saved" });
        } else {
          c.conditions = withCondition(c.conditions, clearDue(found, "save"));
        }
        persist(events, c, { conditions: [...c.conditions] });
      }));
    case "settle_ongoing_damage":
      return done(editCombatant(state, command.instanceId, (c) => {
        const found = c.conditions.find((x) => x.name === command.name);
        if (!found) return;
        c.conditions = withCondition(c.conditions, clearDue(found, "damage"));
        persist(events, c, { conditions: [...c.conditions] });
      }));
    case "end_concentration":
      return done(endHeldConcentration(state, command.instanceId, command.spell, events));
    case "start_concentration":
      return done(editCombatant(state, command.instanceId, (c) => {
        if (c.party_member_id) return;
        c.concentration = { spellId: null, spellName: command.spell, castAtLevel: command.castLevel, startedRound: state.round, appliedEffectIds: [] };
      }));
    case "enter_wildshape":
      return done(editCombatant(state, command.instanceId, (c) => {
        // Player's real hp/max_hp/ac are NEVER modified — beast form is a self-contained overlay.
        // Reverting is simply clearing this field; nothing needs restoring.
        c.wildshape = { ...command.form };
        const patch: PartyMemberUpdate = { wildshape_state: { ...c.wildshape }, wildshapes_used: command.wildshapesUsed };
        const tempHp = command.tempHp ?? 0;
        // `tempHp` is what the edition grants on assuming a form (2024: druid
        // level, Moon 3x); 0 means nothing, and temp HP never stacks.
        if (tempHp > 0) {
          c.temp_hp = betterTempHp(c.temp_hp ?? 0, tempHp) || undefined;
          patch.temp_hp = c.temp_hp ?? 0;
        }
        persist(events, c, patch);
      }));
    case "revert_wildshape": {
      const found = state.combatants.find((x) => x.instance_id === command.instanceId);
      if (!found?.wildshape) return done(state);
      return done(editCombatant(state, command.instanceId, (c) => revertForm(c, events)));
    }
    case "set_size_override":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.size_override = command.size;
      }));
    case "toggle_surprised":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.surprised = !c.surprised;
      }));
    case "toggle_reaction":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.reactionUsed = !c.reactionUsed;
      }));
    case "set_reaction_used":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.reactionUsed = command.used;
      }));
    case "record_move":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.movement_used = (c.movement_used ?? 0) + command.feet;
      }));
    case "undo_move":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.movement_used = Math.max(0, (c.movement_used ?? 0) - command.feet);
      }));
    case "set_action_used":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.action_used = command.used;
      }));
    case "set_bonus_used":
      return done(editCombatant(state, command.instanceId, (c) => {
        c.bonus_used = command.used;
      }));
    case "prime_legendary_actions":
      return done({
        ...state,
        combatants: state.combatants.map((c) => {
          const cap = command.caps[c.instance_id];
          return cap && cap > 0 ? { ...c, legendary_action_cap: cap, legendary_actions_remaining: cap } : c;
        }),
      });
    case "spend_legendary_actions": {
      const found = state.combatants.find((x) => x.instance_id === command.instanceId);
      if (!found || typeof found.legendary_actions_remaining !== "number") return done(state);
      // Clamped at zero: spends what there is.
      const available = found.legendary_actions_remaining;
      const spent = Math.min(available, command.cost);
      events.push({ type: "legendary_spent", instanceId: command.instanceId, spent });
      return done(editCombatant(state, command.instanceId, (c) => {
        c.legendary_actions_remaining = available - spent;
      }));
    }
    case "mark_lair_fired":
      return done(
        state.lairFiredRounds.includes(state.round)
          ? state
          : { ...state, lairFiredRounds: [...state.lairFiredRounds, state.round] },
      );
    case "set_boss_mechanics":
      return done({ ...state, lairEnabled: command.lairEnabled, lairOwnerInstanceId: command.lairOwnerInstanceId });
    case "use_action":
      return done(editCombatant(state, command.instanceId, (c) => {
        const prior = c.action_uses?.[command.action];
        c.action_uses = {
          ...c.action_uses,
          [command.action]: { ...command.limit, used: (prior ? prior.used : 0) + 1 },
        };
      }));
    case "restore_action": {
      const found = state.combatants.find((x) => x.instance_id === command.instanceId);
      if (!found?.action_uses?.[command.action]) return done(state);
      return done(editCombatant(state, command.instanceId, (c) => {
        const prior = c.action_uses?.[command.action];
        if (prior) c.action_uses = { ...c.action_uses, [command.action]: { ...prior, used: 0 } };
      }));
    }
    case "set_death_saves":
      return done(editCombatant(state, command.instanceId, (c) => {
        // Only a party member at 0 HP has saves to tell (a monster at 0 is dead, a companion has none here); the
        // stable/dead consequence is derived from the tally by `dyingStatus`.
        if (!usesDeathSaves(c) || c.hp > 0) return;
        const clamp = (n: number) => Math.min(3, Math.max(0, Math.trunc(n)));
        const patch = adoptDying(c, { successes: clamp(command.successes), failures: clamp(command.failures) }, c.conditions);
        // A tick that changes nothing writes nothing to the sheet.
        if (Object.keys(patch).length > 0) persist(events, c, patch);
      }));
    case "remove_combatant": {
      // `activeIndex` indexes the sorted order, so re-derive the removed
      // entry's sorted position first and shift/clamp accordingly.
      const removedSortedIndex = sortCombatantsByInitiative(state.combatants).findIndex(
        (c) => c.instance_id === command.instanceId,
      );
      if (removedSortedIndex < 0) return done(state);
      const recorded = withTurnRecord(state);
      // What the leaver was holding or anchoring on others has nothing left to count on.
      const combatants = report(
        endSourcedConditions(
          recorded.combatants.filter((c) => c.instance_id !== command.instanceId),
          command.instanceId,
          "source_removed",
        ),
        events,
      );
      const shifted = removedSortedIndex < state.activeIndex ? state.activeIndex - 1 : state.activeIndex;
      const after: EncounterTurnState = { ...recorded, combatants, activeIndex: Math.min(shifted, Math.max(0, combatants.length - 1)) };
      if (!state.started || removedSortedIndex !== state.activeIndex) return done(after);
      // The acting creature left (it fled the map, was banished): its turn is over and the next one begins as any
      // turn does, wrapping into a new round when it was the last. The leaver's own end-of-turn conditions do not run:
      // it is gone and nothing of its turn is left to end (app convention).
      const step = nextTurnIndex(sortCombatantsByInitiative(combatants), null, state.round);
      return done(step === null ? after : startTurn(after, step, deps, events));
    }
  }
}
