import { describe, expect, it } from "vitest";
import { whoIsHere, type HeroStatus } from "./whoIsHere";

const at = { testRun: false, sessionOpen: true };

describe("whoIsHere", () => {
  // The DM is always in the roster, so a count taken from it would never be zero.
  it("waits for players when every seated hero is away", () => {
    expect(whoIsHere(["away", "away", "no_player"], at).label).toBe("Waiting for players");
  });

  it("counts only heroes a person plays", () => {
    expect(whoIsHere(["here", "here", "away", "stand_in", "no_player"], at)).toMatchObject({ label: "2 of 3 here", short: "2/3" });
  });

  it("does not wait for players when no hero has one", () => {
    expect(whoIsHere(["stand_in", "no_player"], at).label).toBe("No players seated");
  });

  it.each<[string, HeroStatus[] | undefined, boolean | undefined]>([
    ["presence has not synced", ["unknown", "no_player"], true],
    ["the seats are not read", undefined, true],
    ["the session is not read", ["away"], undefined],
  ])("claims nothing while %s", (_name, statuses, sessionOpen) => {
    expect(whoIsHere(statuses, { testRun: false, sessionOpen }).kind).toBe("checking");
  });

  it.each([
    ["a test run", { testRun: true, sessionOpen: true }, "Only you"],
    ["no open session", { testRun: false, sessionOpen: false }, "Only you · no session"],
  ])("says the DM is alone in %s", (_name, context, label) => {
    expect(whoIsHere(["here"], context).label).toBe(label);
  });
});
