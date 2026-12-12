import { describe, expect, it } from "vitest";
import type { LocationQuery } from "vue-router";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import { planStart, readStartQuery, rememberedPref, startQuery, toSurprise, type StartPlan } from "./startFight";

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

  it("does not lose the surprise while deciding who rolls and who sees it", () => {
    expect(planStart({ ...players, surprised: ["enemies"] }, { ...table, sessionRunning: false }).surprised).toEqual(["enemies"]);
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
  it.each<StartPlan>([
    players,
    { heroes: "dm", share: true },
    { heroes: "dm", share: false },
    { heroes: "players", share: true, surprised: ["enemies"] },
    { heroes: "dm", share: false, surprised: ["party", "enemies"] },
  ])(
    "reaches the runner as it was planned: %o",
    (plan) => {
      expect(readStartQuery(startQuery(plan))).toEqual(plan);
    },
  );

  it.each<LocationQuery>([{}, { start: "yes" }, { start: "dm", share: "0" }, { start: ["dm", "players"] }, { start: "dm", surprised: "everyone" }])(
    "starts nothing from %o",
    (query) => {
      expect(readStartQuery(query)).toBeNull();
    },
  );

  it("does not let a hand-written address leave an unshared fight waiting for players", () => {
    expect(readStartQuery({ start: "players" })).toEqual({ heroes: "dm", share: false });
  });
});

describe("toSurprise", () => {
  const cultists = { id: "cult", name: "Cultists", color: "#000000", hostile_to: ["players"] };
  const combatants = ["players", "ally", "enemy", "cult", "neutral"].map((faction_id) => ({ instance_id: faction_id, faction_id }));
  const factions = [...DEFAULT_FACTIONS, cultists];

  // app convention (#1437): neutrals are on neither side.
  it.each([
    ["party", ["players", "ally"]],
    ["enemies", ["enemy", "cult"]],
  ] as const)("surprises only the %s side", (side, expected) => {
    expect(toSurprise(combatants, factions, [side])).toEqual(expected);
  });

  it("leaves out whoever is already marked, so marking never lifts the DM's mark", () => {
    const marked = [{ instance_id: "a", faction_id: "enemy", surprised: true }, { instance_id: "b", faction_id: "enemy" }];
    expect(toSurprise(marked, factions, ["enemies"])).toEqual(["b"]);
  });
});
