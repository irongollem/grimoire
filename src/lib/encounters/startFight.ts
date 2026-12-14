// What "Start fight" decides before the runner opens (#1437): who rolls for the heroes, whether this is a test run only
// the DM sees, and which side is surprised. Sharing is not asked: a fight follows the session.
import type { LocationQuery } from "vue-router";
import { SURPRISE_SIDES, type SurpriseSide } from "@/rules/fight/surprise";

export interface StartFightPref {
  heroes: "players" | "dm";
}

export interface StartPlan extends StartFightPref {
  /** No session starts and no player sees the fight. Asked afresh every time, never remembered. */
  testRun?: boolean;
  /** Asked afresh for every fight, so never part of the remembered preference. Absent: nobody. */
  surprised?: SurpriseSide[];
}

export function defaultStartFightPref(): StartFightPref {
  return { heroes: "players" };
}

/**
 * Player rolls only reach a fight the players see, so a test run or a fight without a campaign is rolled by the DM.
 * The plan is built field by field: a stored preference may still carry keys that no longer mean anything.
 */
export function planStart({ heroes, testRun, surprised }: StartPlan, hasCampaign: boolean): StartPlan {
  const test = hasCampaign && !!testRun;
  return toPlan(hasCampaign && !test ? heroes : "dm", test, surprised);
}

function toPlan(heroes: StartPlan["heroes"], testRun: boolean, surprised: SurpriseSide[] | undefined): StartPlan {
  return { heroes, ...(testRun && { testRun }), ...(surprised?.length && { surprised }) };
}

/** What to remember after the sheet is confirmed. A test run forces the DM to roll, so it says nothing about the table. */
export function rememberedPref(previous: StartFightPref, choice: StartPlan): StartFightPref {
  return { heroes: choice.testRun ? previous.heroes : choice.heroes };
}

/** The route intent the runner reads: `?start=players|dm&test=1&surprised=party,enemies`. */
export function startQuery(plan: StartPlan): Record<string, string> {
  const query: Record<string, string> = { start: plan.heroes };
  if (plan.testRun) query.test = "1";
  if (plan.surprised?.length) query.surprised = plan.surprised.join(",");
  return query;
}

/** Null when the route carries no intent, or one with a value this does not write. */
export function readStartQuery(query: LocationQuery): StartPlan | null {
  const { start, test, surprised } = query;
  if (start !== "players" && start !== "dm") return null;
  if (test !== undefined && test !== "1") return null;
  if (surprised !== undefined && typeof surprised !== "string") return null;
  const asked = surprised === undefined ? [] : surprised.split(",");
  if (asked.some((word) => !(SURPRISE_SIDES as readonly string[]).includes(word))) return null;
  const sides = SURPRISE_SIDES.filter((side) => asked.includes(side));
  return toPlan(test === "1" ? "dm" : start, test === "1", sides);
}
