import { describe, expect, it } from "vitest";
import { runnerMoreItems, toolsBadgeCount, type RunnerMoreState } from "./runnerMenu";

const base: RunnerMoreState = { canGenerate: false, autopilot: false };
const everything: RunnerMoreState = { ...base, canGenerate: true, tableScreen: true };
const keys = (state: RunnerMoreState) => runnerMoreItems(state).map((e) => e.key);
const entry = (state: RunnerMoreState, key: string) => runnerMoreItems(state).find((e) => e.key === key);

describe("runnerMoreItems", () => {
  // The destructive entries sit last, and a bar with its own End fight button gets no second one.
  it("ends with Abandon, and adds End fight after it only for a bar without the button", () => {
    expect(keys(everything)).toEqual([
      "reroll-initiative",
      "autopilot",
      "generate-complication",
      "generate-reinforcements",
      "table-screen",
      "abandon",
    ]);
    expect(entry(everything, "abandon")?.danger).toBe(true);
    expect(keys({ ...everything, endInMenu: true }).slice(-2)).toEqual(["abandon", "end-fight"]);
    expect(entry({ ...base, endInMenu: true }, "end-fight")?.label).toBe("End fight");
  });

  it("offers no generators while the campaign's AI is off", () => {
    expect(keys(base).filter((k) => k.startsWith("generate"))).toEqual([]);
  });

  it("always offers autopilot, ticked while on", () => {
    expect(entry({ ...base, autopilot: false }, "autopilot")?.checked).toBe(false);
    expect(entry({ ...base, autopilot: true }, "autopilot")?.checked).toBe(true);
  });

  // Decision 1: the no-map reason is a line in the centre, so More carries no Battle map entry at all.
  it("has no Battle map entry", () => {
    expect(keys(everything)).not.toContain("battle-map");
  });
});

describe("toolsBadgeCount", () => {
  // Bug caught: a fired event still counting, or the three sources not adding up.
  it("adds unfired events, traps and pending events", () => {
    expect(
      toolsBadgeCount({ events: [{ id: "a" }, { id: "b" }], eventsFired: ["b"], traps: [{}], pendingEvents: [{}, {}] }),
    ).toBe(4);
    expect(toolsBadgeCount({ events: [], eventsFired: [], traps: [], pendingEvents: [] })).toBe(0);
  });
});
