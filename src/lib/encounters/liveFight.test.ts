import { describe, expect, it } from "vitest";
import { fightCardState, type FightCardInput } from "./liveFight";

const base: FightCardInput = { finished: false, round: 3, live: false, testRun: false, otherLiveName: null };

describe("fightCardState", () => {
  // Bug caught: the live fight and an older unfinished one both said "Resume", as if two fights ran at once.
  it("fails if the live fight says Resume, or a paused one says Open", () => {
    expect(fightCardState({ ...base, live: true })).toEqual({ kind: "live", chip: "Live", action: "Open" });
    expect(fightCardState({ ...base, otherLiveName: "Ford" })).toMatchObject({ kind: "paused", action: "Resume", chip: "Paused · round 3" });
  });

  // Bug caught: resuming over a live fight silently took it from the players.
  it("fails if resuming over another live fight does not ask first, naming it", () => {
    expect(fightCardState({ ...base, otherLiveName: "Ambush at the ford" })).toMatchObject({ confirm: "Pause Ambush at the ford and resume this one?", makesLive: true });
    expect(fightCardState(base)).toMatchObject({ confirm: null, makesLive: true });
  });

  // Bug caught: a test run asking to pause the real fight, or being sent to the server that refuses it.
  it("fails if a test run asks or moves the live flag", () => {
    expect(fightCardState({ ...base, testRun: true, otherLiveName: "Ford" })).toMatchObject({ chip: "Test run · round 3", confirm: null, makesLive: false });
  });

  // Bug caught: a finished fight, or one never begun, offering Resume.
  it("fails if a finished fight is resumable or one not begun is not startable", () => {
    expect(fightCardState({ ...base, finished: true, live: true })).toEqual({ kind: "done" });
    expect(fightCardState({ ...base, round: null })).toEqual({ kind: "idle" });
  });
});
