// What "Start fight" decides before the runner opens (#1437): who rolls for the heroes and whether the fight is shared.
import type { LocationQuery } from "vue-router";

export interface StartFightPref {
  heroes: "players" | "dm";
  share: boolean;
}

export type StartPlan = StartFightPref;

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
export function planStart(pref: StartFightPref, context: StartFightContext): StartPlan {
  const { hasCampaign, sessionRunning, alreadyLive, chosenNow = false } = context;
  const share = hasCampaign && (alreadyLive || (pref.share && (sessionRunning || chosenNow)));
  return { heroes: share ? pref.heroes : "dm", share };
}

/**
 * What to remember after the sheet is confirmed. The share box only states a preference while a session runs and the
 * fight is not yet live; otherwise it is locked or a one-off, and the earlier preference stands.
 */
export function rememberedPref(previous: StartFightPref, choice: StartFightPref, context: StartFightContext): StartFightPref {
  const shareIsAPreference = context.sessionRunning && !context.alreadyLive;
  return { heroes: choice.heroes, share: shareIsAPreference ? choice.share : previous.share };
}

/** The route intent the runner reads: `?start=players|dm&share=1`. */
export function startQuery(plan: StartPlan): Record<string, string> {
  return plan.share ? { start: plan.heroes, share: "1" } : { start: plan.heroes };
}

/** Null when the route carries no intent, or one with a value this does not write. */
export function readStartQuery(query: LocationQuery): StartPlan | null {
  const { start, share } = query;
  if (start !== "players" && start !== "dm") return null;
  if (share !== undefined && share !== "1") return null;
  const shared = share === "1";
  return { heroes: shared ? start : "dm", share: shared };
}
