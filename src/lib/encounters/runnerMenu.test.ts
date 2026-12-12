import { describe, expect, it } from "vitest";
import { runnerMoreItems, type RunnerMoreState } from "./runnerMenu";

const base: RunnerMoreState = { canShare: true, isLive: false, goingLive: false, canGenerate: false };
const everything: RunnerMoreState = {
  ...base,
  canGenerate: true,
  autopilot: false,
  battleMapReason: "The linked location has no map",
  tableScreen: true,
  manual: true,
};
const keys = (state: RunnerMoreState) => runnerMoreItems(state).map((e) => e.key);
const entry = (state: RunnerMoreState, key: string) => runnerMoreItems(state).find((e) => e.key === key);

describe("runnerMoreItems", () => {
  // #1437 t10: the destructive entries sit last, and a header with its own End button gets no second one.
  it("ends with Abandon, and adds End combat after it only for a header without the button", () => {
    expect(keys(everything)).toEqual([
      "autopilot",
      "generate-complication",
      "generate-reinforcements",
      "share",
      "table-screen",
      "battle-map",
      "manual",
      "abandon",
    ]);
    expect(entry(everything, "abandon")?.danger).toBe(true);
    expect(keys({ ...everything, endInMenu: true }).slice(-2)).toEqual(["abandon", "end-combat"]);
  });

  it("offers to share a fight that is private and to stop sharing one that is live", () => {
    expect(entry(base, "share")?.label).toBe("Share with players");
    expect(entry({ ...base, isLive: true }, "share")?.label).toBe("Stop sharing with players");
    expect(entry({ ...base, goingLive: true }, "share")?.disabled).toBe(true);
    expect(entry({ ...base, canShare: false }, "share")).toBeUndefined();
  });

  // Bug: sharing with no session running starts one and reveals begin announcing; the entry must not do that unannounced.
  it("says that sharing starts the session when none is running, and not while already live", () => {
    expect(entry({ ...base, startsSession: true }, "share")?.label).toBe("Share with players (starts the session)");
    expect(entry({ ...base, isLive: true, startsSession: true }, "share")?.label).toBe("Stop sharing with players");
  });

  it("offers no generators while the campaign's AI is off", () => {
    expect(keys(base).filter((k) => k.startsWith("generate"))).toEqual([]);
  });

  it("offers autopilot only where it is passed, ticked while on", () => {
    expect(entry(base, "autopilot")).toBeUndefined();
    expect(entry({ ...base, autopilot: false }, "autopilot")?.checked).toBe(false);
    expect(entry({ ...base, autopilot: true }, "autopilot")?.checked).toBe(true);
  });

  it("says why there is no battle map, and stays unpressable while the reason is still unknown", () => {
    expect(entry(base, "battle-map")).toBeUndefined();
    expect(entry(everything, "battle-map")).toMatchObject({ disabled: true, reason: "The linked location has no map" });
    expect(entry({ ...base, battleMapReason: "" }, "battle-map")?.disabled).toBe(true);
  });

  // #1437 t10: in the lobby Start fight is the one way to roll; a second one there would skip its questions.
  it("offers to roll initiative again, first, only once the fight has started", () => {
    expect(keys({ ...everything, started: true })[0]).toBe("reroll-initiative");
    expect(keys(everything)).not.toContain("reroll-initiative");
  });
});
