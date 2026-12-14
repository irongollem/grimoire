/**
 * Building the combatants a fight takes in mid-way: a monster or NPC added to
 * a faction, an event's spawn. Pure: the
 * monsters and NPCs come in as data and the id source is injected, so a server
 * builds exactly what the DM's browser does.
 */
import type { RunCombatant, SpawnDef } from "../../types/encounter.types.ts";
import type { Monster } from "../../types/monster.types.ts";
import type { NpcListRow } from "../../types/npc.types.ts";
import { buildMonsterCombatants, buildNpcCombatants } from "../encounterCombatLogic.ts";
import { sortCombatantsByInitiative } from "../combatantSort.ts";
import { recordTurns } from "../turnOrder.ts";
import { madeUpMonster, madeUpStatBlock, type MadeUpDraft } from "./madeUpCreature.ts";

/** What a spawn is built from, supplied by whoever runs the fight (the store's `availableMonsters` / `availableNpcs`). */
export interface SpawnSources {
  monsters: readonly Monster[];
  npcs: readonly NpcListRow[];
  /** Id source for the spawned instance ids; the store passes `Date.now`. Uniqueness only, never behaviour. */
  now?: () => number;
  /** Injected d20 for the spawn's initiative roll while combat runs. */
  rollD20?: () => number;
}

export interface SpawnRequest {
  factionId: string;
  count: number;
  customName?: string;
}

/** `count` copies of a bestiary monster, or none when the monster is not in `sources`. */
export function spawnMonsters(
  sources: SpawnSources,
  started: boolean,
  monsterId: string,
  request: SpawnRequest,
  includeLegendaryActions: boolean,
): RunCombatant[] {
  const monster = sources.monsters.find((m) => m.id === monsterId);
  if (!monster) return [];
  return buildMonsterCombatants(monster, { ...request, started, includeLegendaryActions, now: sources.now, rollD20: sources.rollD20 });
}

/** `count` copies of an NPC, or none when the NPC is not in `sources`. */
export function spawnNpcs(sources: SpawnSources, started: boolean, npcId: string, request: SpawnRequest): RunCombatant[] {
  const npc = sources.npcs.find((n) => n.id === npcId);
  if (!npc) return [];
  return buildNpcCombatants(npc, { ...request, started, now: sources.now, rollD20: sources.rollD20 });
}

/** The initiative the DM typed for newcomers, in place of what their spawn gave them; none typed leaves that. */
export function atInitiative(newcomers: RunCombatant[], initiative: number | null | undefined): RunCombatant[] {
  if (initiative === null || initiative === undefined) return newcomers;
  return newcomers.map((c) => ({ ...c, initiative }));
}

/** `count` copies of a creature the DM made up (#1437): no bestiary id, its stat block on each of them. */
export function spawnMadeUp(
  sources: SpawnSources,
  started: boolean,
  draft: MadeUpDraft,
  request: SpawnRequest & { initiative?: number | null },
): RunCombatant[] {
  const { factionId, count, customName, initiative } = request;
  const block = madeUpStatBlock(draft);
  // The id "made" gives instance ids `spawn-made-<ms>-<n>`.
  const spawned = buildMonsterCombatants(madeUpMonster("made", draft.name, block), {
    factionId, count, customName, started, now: sources.now, rollD20: sources.rollD20,
  });
  const own = spawned.map((c): RunCombatant => {
    const made: RunCombatant = { ...c, stat_block: block };
    delete made.monster_id;
    return made;
  });
  return atInitiative(own, initiative);
}

/**
 * Mid-combat event spawns intentionally don't seed a legendary-action pool
 * (unlike the "add monster to a faction" flow): matches prior behavior, see
 * buildMonsterCombatants.
 */
export function spawnFromDef(sources: SpawnSources, started: boolean, spawn: SpawnDef): RunCombatant[] {
  const request = { factionId: spawn.faction_id, count: spawn.count, customName: spawn.custom_name };
  // Absent `kind` means monster — every event authored before #604 predates
  // the field. See SpawnDef.
  if (spawn.kind === "npc") return spawnNpcs(sources, started, spawn.monster_id, request);
  return spawnMonsters(sources, started, spawn.monster_id, request, false);
}

/**
 * The roster and the turn pointer after `newcomers` join.
 *
 * `activeIndex` is a position in the initiative order, not a combatant. A creature that joins a running fight with a
 * higher initiative than whoever is acting sorts in ahead of them and pushes them one place down, so the same number
 * would now name the newcomer: the turn would silently pass to it, and the creature that was acting would get a
 * second turn later in the round. The pointer follows the combatant instead. A newcomer that sorts in above it has
 * missed this round (`acted_round`): it waits for the next. Before combat starts there is no turn to keep.
 */
export function joinFight(
  fight: { combatants: readonly RunCombatant[]; activeIndex: number; started: boolean; round: number },
  newcomers: readonly RunCombatant[],
): { combatants: RunCombatant[]; activeIndex: number } {
  const combatants = [...fight.combatants, ...newcomers];
  if (!fight.started || newcomers.length === 0) return { combatants, activeIndex: fight.activeIndex };
  const acting = sortCombatantsByInitiative(fight.combatants)[fight.activeIndex];
  if (!acting) return { combatants, activeIndex: fight.activeIndex };
  const sorted = sortCombatantsByInitiative(combatants);
  const at = sorted.findIndex((c) => c.instance_id === acting.instance_id);
  const missed = new Set(sorted.slice(0, at).map((c) => c.instance_id));
  const recorded = recordTurns([...fight.combatants], fight.activeIndex, fight.round);
  const late = newcomers.map((c) => (missed.has(c.instance_id) ? { ...c, acted_round: fight.round } : c));
  return { combatants: [...recorded, ...late], activeIndex: at };
}

/**
 * A clock for spawn ids that never gives the same number twice.
 *
 * A spawned creature's instance id carries the time it was made (`spawn-<monster>-<ms>-<n>`). Two adds of the same
 * monster inside one millisecond (a double click, an event with two spawn actions of one creature) got the same
 * ids: two combatants answering to one id, and since `add_combatants` refuses an id already in the fight, the second
 * group now simply would not appear. Each reading is at least one more than the last.
 */
export function idClock(clock: () => number = Date.now): () => number {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    last = Math.max(clock(), last + 1);
    return last;
  };
}
