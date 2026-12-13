import { describe, expect, it } from "vitest";
import { runnerMoreItems, type RunnerMoreState } from "./runnerMenu";

const base: RunnerMoreState = { canGenerate: false };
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
      "reroll-initiative",
      "autopilot",
      "generate-complication",
      "generate-reinforcements",
      "table-screen",
      "battle-map",
      "manual",
      "abandon",
    ]);
    expect(entry(everything, "abandon")?.danger).toBe(true);
    expect(keys({ ...everything, endInMenu: true }).slice(-2)).toEqual(["abandon", "end-combat"]);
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
});
