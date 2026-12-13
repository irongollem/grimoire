// One fight is live at a time (#1437): the one the players see. Every other fight past round 0 is paused, and the
// encounter list says so, instead of offering "Resume" on two fights as if both ran at once.

export interface FightCardInput {
  finished: boolean;
  /** The round of a fight under way (not ended, past round 0); null when there is none to resume. */
  round: number | null;
  /** This fight is the one the players see. */
  live: boolean;
  /** A rehearsal the players never see: it is never live, so it never displaces one. */
  testRun: boolean;
  /** The name of another fight that is live, or null. */
  otherLiveName: string | null;
}

export type FightCardState =
  | { kind: "done" }
  | { kind: "idle" }
  | { kind: "live"; chip: "Live"; action: "Open" }
  | { kind: "paused"; chip: string; action: "Resume"; confirm: string | null; makesLive: boolean };

export function pausedChip(round: number, testRun: boolean): string {
  return `${testRun ? "Test run" : "Paused"} · round ${round}`;
}

export function pauseQuestion(liveName: string): string {
  return `Pause ${liveName} and resume this one?`;
}

/** What an encounter's card says and does. A test run only routes: it is never shared, so it neither asks nor moves the live flag. */
export function fightCardState({ finished, round, live, testRun, otherLiveName }: FightCardInput): FightCardState {
  if (finished) return { kind: "done" };
  if (round === null) return { kind: "idle" };
  if (live) return { kind: "live", chip: "Live", action: "Open" };
  return {
    kind: "paused",
    chip: pausedChip(round, testRun),
    action: "Resume",
    confirm: !testRun && otherLiveName !== null ? pauseQuestion(otherLiveName) : null,
    makesLive: !testRun,
  };
}
