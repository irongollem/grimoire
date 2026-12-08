import { describe, expect, it } from "vitest";
import { NO_QUESTS } from "../_shared/agent/quests";
import { stateFor } from "./turnSupport";

describe("stateFor hooks", () => {
  const hooks = [{ questId: "q1", title: "HOOK-TITLE", giver: null, place: null, placeId: null, entryBeatId: "b1" }];
  const base = { scene: null, quests: NO_QUESTS, record: [], fights: null };

  // Bug caught: hooks are built from campaign rows and went to the narrator without the table's text screen.
  it("passes the hooks through the screen and not our own ruling", () => {
    const state = stateFor({ ...base, hooks, hookNudge: "OUR-RULING", through: (text) => text.replace("HOOK-TITLE", "[withheld]").replace("OUR-RULING", "[screened ruling]") });
    expect(state).toContain("[withheld]");
    expect(state).not.toContain("HOOK-TITLE");
    expect(state).toContain("OUR-RULING");
  });

  // Bug caught (review of #1426): the quests read failed, take_up_quest was not offered, and the Hooks section still told the narrator to call it.
  it("shows no hooks when the quests could not be read", () => {
    expect(stateFor({ ...base, quests: null, hooks })).not.toContain("HOOK-TITLE");
  });

  it("carries no section and no ruling with no hooks", () => {
    expect(stateFor({ ...base, hooks: [] })).not.toContain("## Hooks");
  });
});
