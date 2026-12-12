import { describe, expect, it } from "vitest";
import type { LocationQuery } from "vue-router";
import { planStart, readStartQuery, rememberedPref, startQuery } from "./startFight";

const table = { hasCampaign: true, sessionRunning: true, alreadyLive: false };
const players = { heroes: "players", share: true } as const;

describe("planStart", () => {
  // app convention (#1437): player rolls only reach a fight that is shared.
  it.each([
    ["the DM remembered not sharing", { heroes: "players", share: false } as const, table],
    ["no session runs", players, { ...table, sessionRunning: false }],
    ["there is no campaign", players, { ...table, hasCampaign: false, alreadyLive: true }],
  ])("does not leave the heroes waiting for rolls nobody can make when %s", (_why, pref, context) => {
    expect(planStart(pref, context)).toEqual({ heroes: "dm", share: false });
  });

  it("keeps a live fight shared whatever was remembered", () => {
    expect(planStart({ heroes: "players", share: false }, { ...table, sessionRunning: false, alreadyLive: true })).toEqual(players);
  });

  it("shares with no session only when the box was ticked just now", () => {
    expect(planStart(players, { ...table, sessionRunning: false, chosenNow: true })).toEqual(players);
  });
});

describe("rememberedPref", () => {
  const previous = { heroes: "dm", share: true } as const;

  it.each([
    ["no session runs", { ...table, sessionRunning: false }],
    ["the fight is already live", { ...table, alreadyLive: true }],
  ])("keeps the earlier share choice when %s", (_why, context) => {
    expect(rememberedPref(previous, { heroes: "players", share: false }, context)).toEqual({ heroes: "players", share: true });
  });

  it("remembers an untick made while a session runs", () => {
    expect(rememberedPref(previous, { heroes: "dm", share: false }, table).share).toBe(false);
  });
});

describe("the route intent", () => {
  it.each([players, { heroes: "dm", share: true } as const, { heroes: "dm", share: false } as const])(
    "reaches the runner as it was planned: %o",
    (plan) => {
      expect(readStartQuery(startQuery(plan))).toEqual(plan);
    },
  );

  it.each<LocationQuery>([{}, { start: "yes" }, { start: "dm", share: "0" }, { start: ["dm", "players"] }])(
    "starts nothing from %o",
    (query) => {
      expect(readStartQuery(query)).toBeNull();
    },
  );

  it("does not let a hand-written address leave an unshared fight waiting for players", () => {
    expect(readStartQuery({ start: "players" })).toEqual({ heroes: "dm", share: false });
  });
});
