// The whole-turn options of one creature, assembled from what a fight function has already read (#1202, #1203).
// Shared by `encounter-options` (which serves them as a read) and `encounter-command` (whose `take_turn` plays one), so
// the two can never disagree about what a creature may do. Pure: the database is the caller's business.

import { atTheirMaximum } from "../../../src/rules/hpMax.ts";
import type { FactionSides } from "../../../src/rules/fight/sides.ts";
import { combatantSpeeds, type SpeedMember } from "../../../src/rules/fight/combatantSpeeds.ts";
import type { D20Extras } from "../../../src/rules/d20.ts";
import { strongestBreakFreeAbility } from "../../../src/rules/fight/resolution/breakFree.ts";
import { actionAvailability } from "../../../src/rules/encounterTurn.ts";
import type { FightMap } from "../../../src/rules/fight/terrain/battleMap.ts";
import { movementBudgetFeet } from "../../../src/rules/fight/terrain/movementBudget.ts";
import { DEFAULT_REACH_FEET } from "../../../src/rules/fight/terrain/sight.ts";
import { creatureKindOf } from "../../../src/rules/fight/spells/creatureKind.ts";
import { boonableNow, castableNow, healableNow, type CastNow } from "../../../src/rules/fight/spells/castNow.ts";
import type { SpellRecord } from "../../../src/rules/fight/spells/spellChoice.ts";
import { turnOptions } from "../../../src/rules/fight/terrain/options/compose.ts";
import { type TurnOption, type UsableAttack } from "../../../src/rules/fight/terrain/options/types.ts";
import type { RunCombatant } from "../../../src/types/encounter.types.ts";
import type { MonsterStatBlock } from "../../../src/types/monster.types.ts";
import type { RulesetKey } from "../../../src/types/ruleset.types.ts";
import { statBlockOf, type StatBlockSources } from "./fightStatBlocks.ts";

/**
 * A creature's melee reach in feet: the longest `reach` among the melee attacks (and melee-or-ranged ones) of its
 * Actions, else 5 ft. A player's is 5 ft too: the weapon's reach on the character sheet is not read.
 */
export function meleeReachFeet(block: MonsterStatBlock | null): number {
  if (block === null || !block.actions) return DEFAULT_REACH_FEET;
  const reaches = block.actions.flatMap((e) => {
    const a = e.structured.kind === "attack" ? e.structured.attack : undefined;
    if (!a || a.delivery === "ranged") return [];
    return [a.reach === undefined ? DEFAULT_REACH_FEET : a.reach];
  });
  return reaches.length === 0 ? DEFAULT_REACH_FEET : Math.max(...reaches);
}

/** The Actions and Bonus Actions the creature can use now: a spent recharge or a used-up N/day ability is left out. */
export function usableAttacks(mover: RunCombatant, block: MonsterStatBlock | null): UsableAttack[] {
  if (block === null) return [];
  const out: UsableAttack[] = [];
  for (const list of ["actions", "bonus_actions"] as const) {
    for (const entry of block[list] ?? []) {
      if (actionAvailability(mover, entry, list).available) out.push({ list, entry });
    }
  }
  return out;
}

export interface TurnOptionsFacts {
  /** The encounter's factions: who fights whom (`src/rules/fight/sides.ts`). */
  factions: FactionSides;
  /** The fight's round, for what only the first round changes (a surprised creature under the 2014 rules has no turn in it). */
  round: number;
  /** The table plays with the Flanking rule (`TableRules`): the options prefer a square that flanks, and weigh the advantage. */
  flanking?: boolean;
  combatants: readonly RunCombatant[];
  mover: RunCombatant;
  ruleset: RulesetKey;
  sources: StatBlockSources;
  /** The party members' sheet speeds; a creature with a stat block never reads one, so a caller that refuses players may pass none. */
  members: SpeedMember[];
  /** What the caller has loaded of the mover's features, worn gear and scores (`playerD20Extras`), so its speed carries Fast Movement and armor's penalty; `{}` for a creature it knows nothing more of. */
  extras: D20Extras;
  /** The fight's map, or null when it has none the rules can use. */
  map: FightMap | null;
  /**
   * The records of every spell the mover lists (`listedSpellNames`), read by the caller and only for a creature that
   * casts: left out, the creature is offered no spell. A caller that never offers spells (a read of the options) may leave it.
   */
  spellRecords?: readonly SpellRecord[];
}

/** The options as `turnOptions` composes them, before any gate or numbers. */
export function assembleTurnOptions(given: TurnOptionsFacts): { options: TurnOption[]; attacks: UsableAttack[]; spells: CastNow[] } {
  // Who is hurt, and what a heal can restore, is judged against each creature's maximum with its own conditions (2014 Exhaustion 4 halves it).
  const combatants = atTheirMaximum(given.combatants, given.ruleset);
  const facts: TurnOptionsFacts = { ...given, combatants, mover: combatants.find((c) => c.instance_id === given.mover.instance_id) ?? given.mover };
  const { mover, sources } = facts;
  const speeds = combatantSpeeds(mover, { monsters: sources.monsters, npcs: sources.npcs, companions: sources.companions, members: facts.members }, { extras: facts.extras, ruleset: facts.ruleset });
  const budgetFeet = movementBudgetFeet({ speed: speeds === null ? null : speeds.speeds.walk, movementUsed: mover.movement_used });
  const block = statBlockOf(mover, sources);
  const attacks = usableAttacks(mover, block);
  const spells = block === null || facts.spellRecords === undefined ? [] : castableNow(block, mover, facts.spellRecords, facts.ruleset, { kindsChecked: true });
  const heals = block === null || facts.spellRecords === undefined ? [] : healableNow(block, mover, facts.spellRecords, facts.ruleset);
  const boons = block === null || facts.spellRecords === undefined ? [] : boonableNow(block, mover, facts.spellRecords, facts.ruleset);
  const options = turnOptions({
    combatants: facts.combatants,
    moverId: mover.instance_id,
    map: facts.map,
    budgetFeet,
    attacks,
    reachOf: (c) => meleeReachFeet(statBlockOf(c, sources)),
    ruleset: facts.ruleset,
    spells,
    heals,
    boons,
    kindOf: (c) => creatureKindOf(c, sources),
    breakFreeAbility: (way) => strongestBreakFreeAbility(block, way),
    factions: facts.factions,
    round: facts.round,
    ...(facts.flanking === true ? { flanking: true } : {}),
  });
  return { options, attacks, spells };
}
