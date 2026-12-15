import { describe, expect, it } from "vitest";
import type { LocationQuery } from "vue-router";
import { planStart, readStartQuery, rememberedPref, startQuery, type StartFightPref, type StartPlan } from "./startFight";

// A preference stored before sharing followed the session.
const stored = { heroes: "players", share: false } as StartFightPref;

describe("planStart", () => {
  // #1437: player rolls only reach a fight the players see.
  it("has the DM roll a test run, whatever was remembered", () => {
    expect(planStart({ heroes: "players", testRun: true }, true)).toEqual({ heroes: "dm", testRun: true });
  });

  it("has the DM roll, and calls nothing a test run, without a campaign", () => {
    expect(planStart({ heroes: "players", testRun: true }, false)).toEqual({ heroes: "dm" });
  });

  it("does not carry a stored share key into the plan", () => {
    expect(planStart(stored, true)).toStrictEqual({ heroes: "players" });
  });

  it("does not lose the surprise while forcing who rolls", () => {
    expect(planStart({ heroes: "players", testRun: true, surprised: ["enemies"] }, true).surprised).toEqual(["enemies"]);
  });
});

describe("rememberedPref", () => {
  it("does not let a test run's forced DM roll replace the table's preference", () => {
    expect(rememberedPref({ heroes: "players" }, { heroes: "dm", testRun: true })).toEqual({ heroes: "players" });
  });

  it("remembers who rolls and nothing else about the fight", () => {
    expect(rememberedPref(stored, { heroes: "dm", surprised: ["party"] })).toStrictEqual({ heroes: "dm" });
  });
});

describe("the route intent", () => {
  it.each<StartPlan>([
    { heroes: "players" },
    { heroes: "dm", testRun: true },
    { heroes: "players", surprised: ["enemies"] },
    { heroes: "dm", testRun: true, surprised: ["party", "enemies"] },
  ])("reaches the runner as it was planned: %o", (plan) => {
    expect(readStartQuery(startQuery(plan))).toStrictEqual(plan);
  });

  it.each<LocationQuery>([{}, { start: "yes" }, { start: "dm", test: "0" }, { start: ["dm", "players"] }, { start: "dm", surprised: "everyone" }])(
    "starts nothing from %o",
    (query) => {
      expect(readStartQuery(query)).toBeNull();
    },
  );

  it("does not let a hand-written address leave a test run waiting for players", () => {
    expect(readStartQuery({ start: "players", test: "1" })).toEqual({ heroes: "dm", testRun: true });
  });
});
