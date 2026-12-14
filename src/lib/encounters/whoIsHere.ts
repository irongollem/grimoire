/**
 * The words for "who is here" in the fight runner's header (#1437). Pure: the
 * caller reads presence, seats and the session, and this only says what it may
 * claim from them.
 */

/**
 * APP CONVENTION (#1437): where one hero's player is. `unknown` is a seated hero
 * before presence has been read, so nobody is called away on an empty roster.
 */
export type HeroStatus = "here" | "away" | "unknown" | "no_player" | "stand_in";

export interface WhoIsHere {
  /** `alone`: nobody else can be in this fight, so there is nothing to list. */
  kind: "alone" | "checking" | "no_players" | "waiting" | "count";
  label: string;
  /** The count alone, for a phone. */
  short: string;
}

/** `sessionOpen` is undefined while the session is still being read. */
export function whoIsHere(
  statuses: readonly HeroStatus[] | undefined,
  { testRun, sessionOpen }: { testRun: boolean; sessionOpen: boolean | undefined },
): WhoIsHere {
  if (testRun) return { kind: "alone", label: "Only you", short: "Only you" };
  if (sessionOpen === false) return { kind: "alone", label: "Only you · no session", short: "Only you · no session" };
  if (sessionOpen === undefined || !statuses || statuses.includes("unknown")) {
    return { kind: "checking", label: "Checking who's here", short: "…" };
  }
  // Only heroes a person plays are counted: the DM is in the presence roster
  // too, and a stand-in or an unclaimed hero is nobody to wait for.
  const seated = statuses.filter((status) => status === "here" || status === "away").length;
  const here = statuses.filter((status) => status === "here").length;
  if (seated === 0) return { kind: "no_players", label: "No players seated", short: "0" };
  const short = `${here}/${seated}`;
  if (here === 0) return { kind: "waiting", label: "Waiting for players", short };
  return { kind: "count", label: `${here} of ${seated} here`, short };
}
