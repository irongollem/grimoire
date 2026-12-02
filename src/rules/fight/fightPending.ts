/**
 * The events that came up and wait for the DM (#911 wave 7), as pure functions of the fight. An `effect` action does not change
 * anything when its event fires: it adds a `PendingEvent`. The players roll their own saves (the database writes the results on the
 * row), the DM rolls or marks the rest, then applies it: what it does goes onto the combatants it lands on (`fight_effects`) and
 * stays there until the DM ends it or the fight does. Nothing is written to a sheet, and nothing here rolls a die.
 *
 * Pure and edge-importable: the DM's browser and the `encounter-command` function run the same code.
 */
import type { EncounterEvent, EventTargets, FightEffectOnCombatant, PendingEvent, RunCombatant } from "../../types/encounter.types.ts";
import type { FightState } from "./fightState.ts";

/** Factions that stand with the table: the players' own, their allies and the bystanders. Anything else is the opposition. */
const NOT_ENEMY_FACTIONS: ReadonlySet<string> = new Set(["players", "ally", "neutral"]);

/** Whether a creature is on the opposition's side of the table: a monster or NPC that is not the players', their ally or a bystander. */
export function isOpposition(c: RunCombatant): boolean {
  return c.type !== "player" && !NOT_ENEMY_FACTIONS.has(c.faction_id);
}

/** Whether a creature is out of the fight for an effect's sake: a monster or NPC at 0 hit points. A character at 0 is dying, not gone. */
function isDead(c: RunCombatant): boolean {
  return c.type !== "player" && c.hp <= 0;
}

/** Who an event's `targets` reaches: those still standing (monsters and NPCs at 0 are left out), in roster order. */
export function eventTargetIds(targets: EventTargets, combatants: readonly RunCombatant[]): string[] {
  return combatants
    .filter((c) => {
      if (isDead(c)) return false;
      if (targets === "everyone") return true;
      if (targets === "party") return c.type === "player";
      return c.type !== "player" && !NOT_ENEMY_FACTIONS.has(c.faction_id);
    })
    .map((c) => c.instance_id);
}

/**
 * The id of the next coming-up of `eventId`: `<event id>:<n>`, n one past the highest the fight still holds (waiting or applied).
 * The browser and the server both compute it from the same state, so they agree without either having to be told. A coming-up
 * that was skipped and is gone leaves no trace, so its number may be used again; nothing still points at it.
 */
export function nextPendingId(state: Pick<FightState, "pendingEvents" | "combatants">, eventId: string): string {
  const prefix = `${eventId}:`;
  let highest = -1;
  const see = (id: string) => {
    if (!id.startsWith(prefix)) return;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > highest) highest = n;
  };
  for (const p of state.pendingEvents) see(p.id);
  for (const c of state.combatants) for (const fx of c.fight_effects ?? []) see(fx.id);
  return `${prefix}${highest + 1}`;
}

/** An `effect` action of `event` coming up: the entry that waits, or null when nobody is left for it to reach. */
export function pendingFromAction(
  state: Pick<FightState, "pendingEvents" | "combatants">,
  event: EncounterEvent,
  action: Extract<EncounterEvent["actions"][number], { type: "effect" }>,
): PendingEvent | null {
  const instance_ids = eventTargetIds(action.targets, state.combatants);
  if (instance_ids.length === 0) return null;
  return {
    id: nextPendingId(state, event.id),
    event_id: event.id,
    label: event.name,
    shown: event.is_player_visible === true,
    instance_ids,
    save: action.save,
    effects: action.effects,
    asked: false,
    results: {},
  };
}

/** What the fight's own commands for a waiting event say. */
export type PendingCommand =
  | { type: "ask_event_saves"; id: string; instanceIds: string[] }
  | { type: "set_event_result"; id: string; instanceId: string; total: number | null; passed: boolean }
  | { type: "apply_event"; id: string; instanceIds: string[] }
  | { type: "skip_event"; id: string }
  | { type: "end_fight_effect"; id: string };

export const PENDING_COMMAND_TYPES = ["ask_event_saves", "set_event_result", "apply_event", "skip_event", "end_fight_effect"] as const satisfies readonly PendingCommand["type"][];

function replaceEntry(state: FightState, id: string, entry: PendingEvent): FightState {
  return { ...state, pendingEvents: state.pendingEvents.map((p) => (p.id === id ? entry : p)) };
}

/** The state after one of the waiting-event commands. An id that is not there (or a creature not in the entry) changes nothing: the same state back. */
export function applyPendingCommand(state: FightState, command: PendingCommand): FightState {
  if (command.type === "end_fight_effect") {
    if (!state.combatants.some((c) => c.fight_effects?.some((fx) => fx.id === command.id))) return state;
    const combatants = state.combatants.map((c) => {
      if (!c.fight_effects?.some((fx) => fx.id === command.id)) return c;
      const { fight_effects: _held, ...rest } = c;
      const left = c.fight_effects.filter((fx) => fx.id !== command.id);
      return left.length > 0 ? { ...rest, fight_effects: left } : rest;
    });
    return { ...state, combatants };
  }
  const entry = state.pendingEvents.find((p) => p.id === command.id);
  if (!entry) return state;
  switch (command.type) {
    case "skip_event":
      return { ...state, pendingEvents: state.pendingEvents.filter((p) => p !== entry) };
    case "ask_event_saves": {
      // Asked once: a second ask must not narrow away a creature that already rolled.
      if (entry.save === null || entry.asked) return state;
      const asked = entry.instance_ids.filter((id) => command.instanceIds.includes(id));
      return replaceEntry(state, entry.id, { ...entry, asked: true, instance_ids: asked });
    }
    case "set_event_result": {
      if (!entry.instance_ids.includes(command.instanceId)) return state;
      const held = entry.results[command.instanceId];
      if (held && held.total === command.total && held.passed === command.passed) return state;
      return replaceEntry(state, entry.id, { ...entry, results: { ...entry.results, [command.instanceId]: { total: command.total, passed: command.passed } } });
    }
    case "apply_event": {
      const landing = new Set(entry.instance_ids.filter((id) => command.instanceIds.includes(id)));
      const effect: FightEffectOnCombatant = { id: entry.id, label: entry.label, shown: entry.shown, effects: entry.effects };
      const combatants = state.combatants.map((c) =>
        landing.has(c.instance_id) ? { ...c, fight_effects: [...(c.fight_effects ?? []).filter((fx) => fx.id !== entry.id), effect] } : c,
      );
      return { ...state, combatants, pendingEvents: state.pendingEvents.filter((p) => p !== entry) };
    }
  }
}

/** What a waiting event keeps once `combatants` is the roster: those who left the fight are dropped from it, and an entry nobody is left in goes. */
export function prunePending(pending: PendingEvent[], combatants: readonly RunCombatant[]): PendingEvent[] {
  if (pending.length === 0) return pending;
  const present = new Set(combatants.map((c) => c.instance_id));
  let changed = false;
  const kept: PendingEvent[] = [];
  for (const entry of pending) {
    if (entry.instance_ids.every((id) => present.has(id)) && Object.keys(entry.results).every((id) => present.has(id))) {
      kept.push(entry);
      continue;
    }
    changed = true;
    const instance_ids = entry.instance_ids.filter((id) => present.has(id));
    if (instance_ids.length === 0) continue;
    kept.push({ ...entry, instance_ids, results: Object.fromEntries(Object.entries(entry.results).filter(([id]) => present.has(id))) });
  }
  return changed ? kept : pending;
}
