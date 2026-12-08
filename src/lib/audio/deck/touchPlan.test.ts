import { describe, expect, it } from "vitest";
import { EDIT_HOLD_MS, TOUCH_HOLD_MS, touchPlan } from "./touchPlan";

describe("touchPlan", () => {
  it("thresholds are 120 ms to play a held pad and 600 ms to open the sheet", () => {
    // Bug: a drifted constant would make a tap open the sheet or a hold never reach it.
    expect(TOUCH_HOLD_MS).toBe(120);
    expect(EDIT_HOLD_MS).toBe(600);
  });

  it.each(["trigger", "toggle", "gate", "repeat"] as const)("an unlocked deck selects on a tap and edits on a hold, whatever the mode (%s)", (mode) => {
    // Bug: a gate pad in an unlocked deck played on touch, so arranging a deck made noise.
    expect(touchPlan({ editing: true, holdToEdit: true, mode })).toEqual({ fireAtMs: null, editAtMs: 600, onLift: "select" });
    expect(touchPlan({ editing: true, holdToEdit: false, mode })).toEqual({ fireAtMs: null, editAtMs: 600, onLift: "select" });
  });

  it.each(["trigger", "toggle"] as const)("a locked %s pad taps to play and holds to edit", (mode) => {
    expect(touchPlan({ editing: false, holdToEdit: true, mode })).toEqual({ fireAtMs: null, editAtMs: 600, onLift: "press" });
  });

  it.each(["gate", "repeat"] as const)("a locked %s pad plays by holding and never opens a sheet", (mode) => {
    // Bug: holding a gate pad for 600 ms opened its sheet over the sound being played.
    expect(touchPlan({ editing: false, holdToEdit: true, mode })).toEqual({ fireAtMs: 120, editAtMs: null, onLift: "press" });
  });

  it.each(["trigger", "toggle", "gate", "repeat"] as const)("the dock (no hold to edit) keeps its old rule for %s", (mode) => {
    // Bug: the dock has no sheet, so a long hold there would do nothing at all.
    expect(touchPlan({ editing: false, holdToEdit: false, mode })).toEqual({ fireAtMs: 120, editAtMs: null, onLift: "press" });
  });
});
