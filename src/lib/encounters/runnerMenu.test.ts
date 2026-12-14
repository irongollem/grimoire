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

  // Bug caught: Look up and the View toggles lost on a compact bar that has no button for them.
  it("lists Look up and the View toggles (ticked as set) with Reset view, before Abandon, for a bar without their buttons", () => {
    const state: RunnerMoreState = { ...base, lookUp: true, view: [{ key: "showGrid", label: "Grid", checked: true }, { key: "showFog", label: "Fog", checked: false }] };
    expect(keys(state)).toEqual(["reroll-initiative", "autopilot", "look-up", "view:showGrid", "view:showFog", "reset-view", "abandon"]);
    expect(entry(state, "view:showGrid")?.checked).toBe(true);
    expect(entry(state, "view:showFog")?.checked).toBe(false);
    expect(keys(base)).not.toContain("look-up");
    expect(keys(base)).not.toContain("reset-view");
  });

  // Bug caught: Previous turn lost on a tablet whose compact bar has no button for it.
  it("leads with Previous turn when the bar has no button for it, disabled with its reason on the first turn", () => {
    expect(keys({ ...base, prevTurn: { disabled: false } })[0]).toBe("prev-turn");
    const first = entry({ ...base, prevTurn: { disabled: true, reason: "First turn" } }, "prev-turn");
    expect(first?.disabled).toBe(true);
    expect(first?.reason).toBe("First turn");
    expect(keys(base)).not.toContain("prev-turn");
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
