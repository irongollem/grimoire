/**
 * Turn order: who gets a turn and who is next. Kept apart
 * from `encounterCombatLogic` because the dashboard's initiative widget needs
 * only this: small enough to be copied into the dashboard's chunk, where the
 * full combat module would be fetched as a file of its own (the 8 kB rule in
 * vite.config.ts `codeSplitting`).
 */
import type { RunCombatant } from "../types/encounter.types.ts";
import { sortCombatantsByInitiative } from "./combatantSort.ts";
import { takesTurnsInFight } from "./fight/standing.ts";

type TurnFacts = Pick<RunCombatant, "hp" | "type"> & Partial<Pick<RunCombatant, "death_saves" | "party_member_id">>;

/** Whether a combatant gets turns: alive monsters, and players who are down but not dead (a down player still gets a
 *  turn for death saves). A downed monster's, a dead character's and a downed companion's turns are skipped. */
export function takesTurns(c: TurnFacts): boolean {
  return takesTurnsInFight(c);
}

/** Index (into a sorted list) of the first combatant able to act this round (`takesTurns`). */
export function findFirstActiveIndex(sorted: readonly TurnFacts[]): number {
  const firstAlive = sorted.findIndex(takesTurns);
  return firstAlive >= 0 ? firstAlive : 0;
}

/** Whether a combatant has had a turn in `round` (or was passed over as having had it, `recordTurns`). */
export function hasActed(c: Pick<RunCombatant, "acted_round">, round: number): boolean {
  return c.acted_round !== undefined && c.acted_round >= round;
}

/** Whether this fight keeps track of turns yet: one begun before `acted_round` existed has it on nobody. */
function turnsRecorded(combatants: readonly Pick<RunCombatant, "acted_round">[]): boolean {
  return combatants.some((c) => c.acted_round !== undefined);
}

/**
 * The roster of a running fight with its turns on record. A fight begun before they were recorded is read the only way
 * it can be: everyone at or before the acting place has had this round's turn, so nobody acts again. Call it before
 * anything changes the order. Returns the input list when there is nothing to add.
 */
export function recordTurns(combatants: RunCombatant[], activeIndex: number, round: number): RunCombatant[] {
  if (turnsRecorded(combatants)) return combatants;
  const done = new Set(sortCombatantsByInitiative(combatants).slice(0, activeIndex + 1).map((c) => c.instance_id));
  if (done.size === 0) return combatants;
  return combatants.map((c) => (done.has(c.instance_id) ? { ...c, acted_round: round } : c));
}

/**
 * Who takes the turn after this one: the highest in the order who takes turns and has not had one this round, so
 * nobody acts twice and a late initiative roll above the actor goes next. With nobody waiting, the top of the order
 * opens a new round (`wrapped`). Null when nobody is left to act.
 *
 * `sorted` is in initiative order. `activeIndex` is the actor's place in it, null when the actor has just left the
 * fight. A fight with no turns on record is read as in `recordTurns`.
 */
export function nextTurnIndex(
  sorted: readonly (TurnFacts & Pick<RunCombatant, "acted_round">)[],
  activeIndex: number | null,
  round: number,
): { sortedIndex: number; wrapped: boolean } | null {
  const recorded = turnsRecorded(sorted);
  const waiting = sorted.findIndex((c, i) => {
    if (i === activeIndex || !takesTurns(c)) return false;
    return recorded ? !hasActed(c, round) : activeIndex === null || i > activeIndex;
  });
  if (waiting >= 0) return { sortedIndex: waiting, wrapped: false };
  const top = sorted.findIndex(takesTurns);
  return top < 0 ? null : { sortedIndex: top, wrapped: true };
}
