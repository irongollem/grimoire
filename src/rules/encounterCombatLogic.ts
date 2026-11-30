/**
 * Pure, data-in/data-out logic extracted from the encounterRun store: initiative
 * rolling, event-trigger evaluation, and spawned-combatant
 * construction. Kept separate so this math can be unit-tested without Pinia and
 * so the store itself stays under the project's soft file-size cap — the store
 * keeps state mutation, persistence, and realtime orchestration and delegates
 * the actual computation here.
 */
import { rollDie } from "../lib/dice/dice.ts";
import { abilityMod } from "./abilityScore.ts";
import { flooredDie } from "./d20.ts";
import { boonDie } from "./fight/boons.ts";
import { initiativeModifier, initiativeRoll, type InitiativeSource } from "./initiative.ts";
import type { RollMode } from "../systems/dnd5e/dice/rollMode.ts";
import type { RulesetKey } from "../types/ruleset.types.ts";
import { hitPointsToMax } from "../lib/dice/dice.ts";
import { sizeToFootprint } from "../lib/battlemap/tokenFootprint.ts";
import { resolveTokenArt } from "../lib/battlemap/tokenArt.ts";
import type { RunCombatant, EventTrigger } from "../types/encounter.types.ts";
import type { Monster, MonsterStatBlock } from "../types/monster.types.ts";
import type { NpcListRow } from "../types/npc.types.ts";

// ── Initiative rolling ──────────────────────────────────────────────────────

/**
 * An automatic initiative d20 test. At disadvantage (a condition that hampers ability checks, PHB 2014 / SRD 5.2 "Initiative" is
 * a DEX check) it rolls two d20s and keeps the lower; at advantage, the higher. A floor on the natural roll raises the die the
 * total uses, and the dice the answer adds are rolled after it (`rollAny`). `rollD20` and `rollAny` are injectable so tests can
 * pin the dice.
 */
export function rollInitiativeValue(
  roll: { modifier: number; mode: RollMode; floor?: number | null; dice?: readonly string[] },
  rollD20: () => number = () => rollDie(20),
  rollAny: (sides: number) => number = rollDie,
): number {
  const first = rollD20();
  const die = roll.mode === "normal" ? first : roll.mode === "advantage" ? Math.max(first, rollD20()) : Math.min(first, rollD20());
  let added = 0;
  for (const expression of roll.dice === undefined ? [] : roll.dice) {
    const extra = boonDie("", expression);
    if (extra === null) continue;
    let faces = 0;
    for (const [sides, count] of Object.entries(extra.counts)) for (let i = 0; i < (count === undefined ? 0 : count); i++) faces += rollAny(Number(sides));
    added += extra.sign * faces + extra.flat;
  }
  return flooredDie(die, roll.floor) + roll.modifier + added;
}

/** A freshly spawned monster has no conditions, so it rolls its plain modifier. */
function spawnInitiative(stats: InitiativeSource, rollD20?: () => number): number {
  return rollInitiativeValue({ modifier: initiativeModifier(stats), mode: "normal" }, rollD20);
}

/** Re-rolls every combatant's initiative and returns a Map of instance_id →
 *  new value. Pure — does not mutate `combatants`; the caller applies the
 *  results (used for the "Random Initiative Each Round" optional rule). Each
 *  one rolls what `initiativeRoll` gives it, conditions included. */
export function rollAllInitiativeValues(
  combatants: readonly (Pick<RunCombatant, "instance_id" | "conditions"> & InitiativeSource)[],
  ruleset: RulesetKey,
  rollD20: () => number = () => rollDie(20),
): Map<string, number> {
  const results = new Map<string, number>();
  for (const c of combatants) results.set(c.instance_id, rollInitiativeValue(initiativeRoll(c, ruleset), rollD20));
  return results;
}

// ── Event triggers ───────────────────────────────────────────────────────────

/** Whether an event's trigger condition currently holds. Pure given the
 *  trigger and a read-only snapshot of round/combatants. */
export function evaluateTrigger(
  trigger: EventTrigger,
  combatants: readonly Pick<RunCombatant, "def_id" | "max_hp" | "hp">[],
  round: number,
): boolean {
  if (trigger.type === "round_start") return round >= trigger.round;
  if (trigger.type === "combatant_hp_pct") {
    return combatants
      .filter((c) => c.def_id === trigger.combatant_def_id)
      .some((c) => c.max_hp > 0 && (c.hp / c.max_hp) * 100 <= trigger.pct);
  }
  if (trigger.type === "combatant_dies") {
    return combatants
      .filter((c) => c.def_id === trigger.combatant_def_id)
      .some((c) => c.hp <= 0);
  }
  return false;
}

// ── Combat numbers from a stat block ────────────────────────────────────────

type CombatStats = Pick<RunCombatant, "hp" | "max_hp" | "ac" | "dex_mod" | "initiative_bonus" | "placeholder_stats">;

/**
 * The numbers a monster's or NPC's stat block gives its combatant, for every
 * builder (the encounter roster and a mid-fight spawn alike).
 *
 * A source with no hit points to read (an NPC written without a stat block, a
 * monster whose HP was left blank) still joins the fight, on `fallbackHp` and
 * AC 10, and is marked `placeholder_stats` so the run takes the real numbers
 * once the DM writes them (`adoptStatBlock`).
 */
export function combatStats(sb: MonsterStatBlock | null | undefined, fallbackHp: number): CombatStats {
  const readHp = hitPointsToMax(sb?.hit_points, 0);
  const maxHp = readHp > 0 ? readHp : fallbackHp;
  return {
    hp: maxHp,
    max_hp: maxHp,
    ac: String(sb?.armor_class ?? 10),
    dex_mod: abilityMod(Number(sb?.dex ?? 10)),
    initiative_bonus: sb?.initiative_bonus ?? null,
    ...(readHp > 0 ? {} : { placeholder_stats: true }),
  };
}

/**
 * The real numbers a combatant that joined on stand-ins takes from its stat
 * block. Carried by the `adopt_stats` fight command so the one who computes
 * them (the runner, which holds the monsters and NPCs) and the one who applies
 * them (the browser's engine, or a server) agree. `hp` is not in here: it
 * depends on the damage taken at the moment of applying (`applyAdoptedStats`).
 */
export interface AdoptedStats {
  max_hp: number;
  ac: string;
  dex_mod: number;
  initiative_bonus: number | null;
  /** The stat block has legendary actions and the combatant is a monster with no pool yet: it gets the usual 3. */
  legendary: boolean;
}

/**
 * What a combatant that joined on stand-in numbers should take from the stat
 * block its monster or NPC has now. Null when there is nothing to adopt: the
 * combatant has its real numbers already, or the stat block still has no hit
 * points.
 */
export function adoptedStatsFor(c: RunCombatant, sb: MonsterStatBlock | null | undefined): AdoptedStats | null {
  if (!c.placeholder_stats) return null;
  const stats = combatStats(sb, c.max_hp);
  if (stats.placeholder_stats) return null;
  return {
    max_hp: stats.max_hp,
    ac: stats.ac,
    dex_mod: stats.dex_mod,
    initiative_bonus: stats.initiative_bonus ?? null,
    legendary: Boolean(c.monster_id && c.legendary_action_cap === undefined && sb?.legendary_actions?.length),
  };
}

/**
 * The combatant with `stats` adopted. Damage taken so far carries over (a
 * stand-in at 7 of 10 is 3 down on the real maximum too), and a combatant
 * already down stays down. Initiative is never touched: it was rolled, and
 * re-rolling would reorder the fight. A combatant that is not on stand-in
 * numbers is returned unchanged, so a repeated command does nothing.
 */
export function applyAdoptedStats(c: RunCombatant, stats: AdoptedStats): RunCombatant {
  if (!c.placeholder_stats) return c;
  const next: RunCombatant = {
    ...c,
    max_hp: stats.max_hp,
    ac: stats.ac,
    dex_mod: stats.dex_mod,
    initiative_bonus: stats.initiative_bonus,
    hp: c.hp <= 0 ? 0 : Math.max(1, stats.max_hp - (c.max_hp - c.hp)),
  };
  delete next.placeholder_stats;
  if (stats.legendary && c.legendary_action_cap === undefined) {
    next.legendary_action_cap = 3;
    next.legendary_actions_remaining = 3;
  }
  return next;
}

/** A combatant that joined on stand-in numbers, given the stat block its monster or NPC has now; null when there is nothing to adopt. */
export function adoptStatBlock(c: RunCombatant, sb: MonsterStatBlock | null | undefined): RunCombatant | null {
  const stats = adoptedStatsFor(c, sb);
  return stats ? applyAdoptedStats(c, stats) : null;
}

// ── Spawned-combatant construction ──────────────────────────────────────────

export interface MonsterSpawnOptions {
  factionId: string;
  count: number;
  customName?: string;
  /** Rolls initiative immediately when true (combat already running); leaves
   *  it null otherwise, same as an unrolled roster entry. */
  started: boolean;
  /** Only the "add monster to a faction" flow seeds a legendary-action pool —
   *  mid-combat event spawns intentionally don't, matching prior behavior. */
  includeLegendaryActions?: boolean;
  rollD20?: () => number;
  /** Id source for the instance-id prefix; defaults to the clock. A server passes its own. */
  now?: () => number;
}

/** Builds the RunCombatant entries for `count` copies of a monster. Pure
 *  aside from the clock in the instance-id prefix unless `now` is injected
 *  (uniqueness only, not behavior); the caller pushes the result onto `combatants`. */
export function buildMonsterCombatants(monster: Monster, opts: MonsterSpawnOptions): RunCombatant[] {
  const sb = monster.stat_block;
  const stats = combatStats(sb, 1);
  const spawnKey = `spawn-${monster.id}-${(opts.now ?? Date.now)()}`;
  const legendaryCap = opts.includeLegendaryActions && sb?.legendary_actions?.length ? 3 : undefined;

  const out: RunCombatant[] = [];
  for (let i = 0; i < opts.count; i++) {
    const displayName = opts.count > 1 ? `${opts.customName || monster.name} ${i + 1}` : opts.customName || monster.name;
    out.push({
      instance_id: `${spawnKey}-${i}`,
      type: "monster",
      name: displayName,
      faction_id: opts.factionId,
      initiative: opts.started ? spawnInitiative(stats, opts.rollD20) : null,
      ...stats,
      conditions: [],
      curses: [],
      death_saves: { successes: 0, failures: 0 },
      monster_id: monster.id,
      reveal_state: "hidden",
      portrait_url: monster.image_url ?? null,
      portrait_focal_point: monster.portrait_focal_point ?? null,
      token_url: resolveTokenArt(monster)?.tokenUrl,
      size: monster.size,
      footprint: sizeToFootprint(monster.size),
      ...(legendaryCap !== undefined && {
        legendary_action_cap: legendaryCap,
        legendary_actions_remaining: legendaryCap,
      }),
    });
  }
  return out;
}

export interface NpcSpawnOptions {
  factionId: string;
  count: number;
  customName?: string;
  started: boolean;
  rollD20?: () => number;
  /** Id source for the instance-id prefix; defaults to the clock. */
  now?: () => number;
}

/** Builds the RunCombatant entries for `count` copies of an NPC. Same shape
 *  as `buildMonsterCombatants` minus legendary actions. A 2024 stat block's
 *  listed Initiative is what the book rolls, for an NPC as for a monster. */
export function buildNpcCombatants(npc: NpcListRow, opts: NpcSpawnOptions): RunCombatant[] {
  const stats = combatStats(npc.stat_block, 10);
  const spawnKey = `spawn-npc-${npc.id}-${(opts.now ?? Date.now)()}`;

  const out: RunCombatant[] = [];
  for (let i = 0; i < opts.count; i++) {
    const displayName = opts.count > 1 ? `${opts.customName || npc.name} ${i + 1}` : opts.customName || npc.name;
    out.push({
      instance_id: `${spawnKey}-${i}`,
      type: "monster",
      name: displayName,
      faction_id: opts.factionId,
      initiative: opts.started ? spawnInitiative(stats, opts.rollD20) : null,
      ...stats,
      conditions: [],
      curses: [],
      death_saves: { successes: 0, failures: 0 },
      npc_id: npc.id,
      reveal_state: "hidden",
      portrait_url: npc.portrait_url ?? null,
      portrait_focal_point: npc.portrait_focal_point ?? null,
      token_url: resolveTokenArt(npc)?.tokenUrl,
      size: npc.size,
      footprint: sizeToFootprint(npc.size),
    });
  }
  return out;
}
