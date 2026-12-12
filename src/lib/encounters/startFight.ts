// What "Start fight" decides before the runner opens (#1437): who rolls for the heroes, whether the fight is shared, and
// which side is surprised.
import type { LocationQuery } from "vue-router";
import { enemyFactionIds } from "@/lib/encounters/difficulty";
import type { FactionDef, RunCombatant } from "@/types/encounter.types";

export interface StartFightPref {
  heroes: "players" | "dm";
  share: boolean;
}

/** The party is the heroes and their allies; the enemies are whoever is hostile to them. Neutrals are neither. */
export type SurpriseSide = "party" | "enemies";

const SURPRISE_SIDES: readonly SurpriseSide[] = ["party", "enemies"];
const PARTY_FACTIONS = new Set(["players", "ally"]);

export interface StartPlan extends StartFightPref {
  /** Asked afresh for every fight, so never part of the remembered preference. Absent: nobody. */
  surprised?: SurpriseSide[];
}

export interface StartFightContext {
  hasCampaign: boolean;
  sessionRunning: boolean;
  alreadyLive: boolean;
  /**
   * The share tick was made in the sheet just now, not remembered. It may share with no session running
   * (which starts one); a remembered tick never does.
   */
  chosenNow?: boolean;
}

export function defaultStartFightPref(): StartFightPref {
  return { heroes: "players", share: true };
}

/** Player rolls only arrive while a fight is shared, so an unshared fight is always rolled by the DM. */
export function planStart(pref: StartPlan, context: StartFightContext): StartPlan {
  const { hasCampaign, sessionRunning, alreadyLive, chosenNow = false } = context;
  const share = hasCampaign && (alreadyLive || (pref.share && (sessionRunning || chosenNow)));
  return withSurprise({ heroes: share ? pref.heroes : "dm", share }, pref.surprised);
}

function withSurprise(plan: StartPlan, surprised: SurpriseSide[] | undefined): StartPlan {
  return surprised?.length ? { ...plan, surprised } : plan;
}

/** Who still has to be marked surprised. A combatant the DM already marked is left out, so marking never lifts a mark. */
export function toSurprise(
  combatants: readonly Pick<RunCombatant, "instance_id" | "faction_id" | "surprised">[],
  factions: readonly FactionDef[],
  sides: readonly SurpriseSide[],
): string[] {
  const enemies = enemyFactionIds(factions);
  return combatants
    .filter((c) => !c.surprised)
    .filter((c) => (sides.includes("party") && PARTY_FACTIONS.has(c.faction_id)) || (sides.includes("enemies") && enemies.has(c.faction_id)))
    .map((c) => c.instance_id);
}

/**
 * What to remember after the sheet is confirmed. The share box only states a preference while a session runs and the
 * fight is not yet live; otherwise it is locked or a one-off, and the earlier preference stands.
 */
export function rememberedPref(previous: StartFightPref, choice: StartFightPref, context: StartFightContext): StartFightPref {
  const shareIsAPreference = context.sessionRunning && !context.alreadyLive;
  return { heroes: choice.heroes, share: shareIsAPreference ? choice.share : previous.share };
}

/** The route intent the runner reads: `?start=players|dm&share=1&surprised=party,enemies`. */
export function startQuery(plan: StartPlan): Record<string, string> {
  const query: Record<string, string> = { start: plan.heroes };
  if (plan.share) query.share = "1";
  if (plan.surprised?.length) query.surprised = plan.surprised.join(",");
  return query;
}

/** Null when the route carries no intent, or one with a value this does not write. */
export function readStartQuery(query: LocationQuery): StartPlan | null {
  const { start, share, surprised } = query;
  if (start !== "players" && start !== "dm") return null;
  if (share !== undefined && share !== "1") return null;
  if (surprised !== undefined && typeof surprised !== "string") return null;
  const asked = surprised === undefined ? [] : surprised.split(",");
  const sides = SURPRISE_SIDES.filter((side) => asked.includes(side));
  if (asked.some((word) => !(SURPRISE_SIDES as readonly string[]).includes(word))) return null;
  const shared = share === "1";
  return withSurprise({ heroes: shared ? start : "dm", share: shared }, sides);
}
