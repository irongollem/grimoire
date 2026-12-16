/**
 * What the Encounter difficulty advisor card says (#1449 round 5): the headline, the working lines and the XP budget bar
 * for a party and a list of creatures. There is no maths of its own here: the numbers come from `calculateDifficulty`,
 * the one calculation the encounter page and the Encounters list use. This only words and scales its result.
 */
import { crLabel, crToNumber } from "@/lib/monsterDisplay";
import { enemyFactionIds } from "@/rules/fight/sides";
import { calculateDifficulty, crToXp, type DifficultyLabel, type DifficultyResult } from "@/types/encounter.types";

export interface AdviceCreature {
  id: string;
  name: string;
  /** Challenge rating as the stat block writes it ("1/4", "3"); null when the monster has none. */
  cr: string | null;
  count: number;
}

/** What the encounter page hands the card when it opens it: the creatures in the encounter. */
export interface EncounterAdviceContext {
  creatures: AdviceCreature[];
}

/**
 * The creatures an encounter hands the card, from its combatants: only those on a side that stands against the party and
 * that are a monster (an NPC enemy has no challenge rating to read here). The encounter's sheet and its editor both call this,
 * so the two buttons open the same card.
 */
export function encounterAdviceContext(
  combatants: readonly { monster_id?: string | null; faction_id: string; custom_name?: string | null; count: number }[],
  factions: Parameters<typeof enemyFactionIds>[0],
  monsters: readonly { id: string; name: string; stat_block: { challenge_rating?: string | null } }[],
): EncounterAdviceContext {
  const enemies = enemyFactionIds(factions);
  return {
    creatures: mergeCreatures(
      combatants
        .filter((c) => c.monster_id && enemies.has(c.faction_id))
        .map((c) => {
          const monster = monsters.find((m) => m.id === c.monster_id);
          return { id: c.monster_id ?? "", name: c.custom_name || monster?.name || "Unknown creature", cr: monster?.stat_block.challenge_rating ?? null, count: c.count };
        }),
    ),
  };
}

/**
 * One row per monster id: rows of the same monster (a "Goblin" and a custom-named "Goblin Archer") add their counts and the
 * first row's name wins, so the card never holds two creatures with one id.
 */
export function mergeCreatures(creatures: readonly AdviceCreature[]): AdviceCreature[] {
  const merged = new Map<string, AdviceCreature>();
  for (const c of creatures) {
    const seen = merged.get(c.id);
    if (seen) seen.count += c.count;
    else merged.set(c.id, { ...c });
  }
  return [...merged.values()];
}

export interface AdviceTick {
  label: "Easy" | "Medium" | "Hard" | "Deadly";
  xp: number;
  /** Where the tick sits on the bar, 0 to 100. */
  pct: number;
}

export interface EncounterAdvice {
  headline: string;
  working: string[];
  /** Null until there is a party and a creature to judge. */
  difficulty: DifficultyResult | null;
  bar: { ticks: AdviceTick[]; fillPct: number; description: string } | null;
}

const BAR_ROOM = 1.25;

export function adviseEncounter(creatures: readonly AdviceCreature[], partyLevels: readonly number[]): EncounterAdvice {
  if (creatures.length === 0) {
    return { headline: "Add a creature", working: ["Pick creatures below to see how hard they are."], difficulty: null, bar: null };
  }
  if (partyLevels.length === 0) {
    return { headline: "Add a hero", working: ["The thresholds come from the party's levels."], difficulty: null, bar: null };
  }
  // A creature with no challenge rating counts nothing: it is left out of the sum (it would still raise the group multiplier)
  // and the working says how many were left out.
  const counted = creatures.filter((c) => knownCr(c.cr) !== null);
  const skipped = creatures.length - counted.length;
  const skippedNote = skipped
    ? [`${skipped} creature${skipped === 1 ? " is" : "s are"} not counted: ${skipped === 1 ? "its" : "their"} challenge rating is unknown.`]
    : [];
  if (counted.length === 0) {
    return { headline: "CR unknown", working: skippedNote, difficulty: null, bar: null };
  }
  const d = calculateDifficulty(counted.map((c) => ({ cr: c.cr, count: c.count })), [...partyLevels]);
  const t = d.partyThresholds;
  const working = [
    ...skippedNote,
    `Total XP ${d.rawXp.toLocaleString()}, times ${d.multiplier} for ${d.enemyCount} creature${d.enemyCount === 1 ? "" : "s"}, makes ${d.adjustedXp.toLocaleString()} adjusted XP.`,
    `For ${partyLevels.length} hero${partyLevels.length === 1 ? "" : "es"}: Easy ${t.easy.toLocaleString()}, Medium ${t.medium.toLocaleString()}, Hard ${t.hard.toLocaleString()}, Deadly ${t.deadly.toLocaleString()} XP.`,
  ];
  const max = Math.max(t.deadly * BAR_ROOM, d.netXp, 1);
  // `max` is never below the fill, so no tick or fill runs past the bar.
  const pct = (xp: number) => (xp / max) * 100;
  const ticks: AdviceTick[] = [
    { label: "Easy", xp: t.easy, pct: pct(t.easy) },
    { label: "Medium", xp: t.medium, pct: pct(t.medium) },
    { label: "Hard", xp: t.hard, pct: pct(t.hard) },
    { label: "Deadly", xp: t.deadly, pct: pct(t.deadly) },
  ];
  return {
    headline: d.label,
    working,
    difficulty: d,
    bar: {
      ticks,
      fillPct: pct(d.netXp),
      description: `${d.netXp.toLocaleString()} adjusted XP against Easy ${t.easy}, Medium ${t.medium}, Hard ${t.hard}, Deadly ${t.deadly}: ${d.label}`,
    },
  };
}

/** What a creature row says under its name: "CR 1/4 · 50 XP each", in the app's CR text ("0.25" reads "1/4"). */
export function creatureXpLine(cr: string | null): string {
  const known = knownCr(cr);
  return known === null ? "CR unknown · not counted" : `${crLabel(known)} · ${crToXp(known).toLocaleString()} XP each`;
}

/** A challenge rating the app can read as a number, trimmed; blank, "?" or other text a stat block has carried is unknown. */
function knownCr(cr: string | null): string | null {
  return cr !== null && crToNumber(cr) !== null ? cr.trim() : null;
}

/** Fill colour by word, as design tokens. */
export const ADVICE_FILL: Record<DifficultyLabel, string> = {
  Trivial: "bg-muted-foreground",
  Easy: "bg-tone-success",
  Medium: "bg-gold-500",
  Hard: "bg-tone-caution",
  Deadly: "bg-tone-danger",
  Legendary: "bg-tone-arcane",
};
