import { describe, expect, it } from "vitest";
import { levelEffectsError } from "./levelEffects";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { TrackerDef } from "@/types/rule.types";

const tracker = (effects: unknown[]): TrackerDef => ({ label: "Cold", type: "level", min: 0, max: 4, levels: [{ value: 0, label: "Warm" }, { value: 2, label: "Frozen", effects: effects as PassiveEffect[] }] });

describe("levelEffectsError", () => {
  it("is nothing for a tracker with no levels, no effects, or effects that read", () => {
    expect(levelEffectsError(null)).toBeNull();
    expect(levelEffectsError({ label: "Dread", type: "points", min: 0, max: 5 })).toBeNull();
    expect(levelEffectsError(tracker([]))).toBeNull();
    expect(levelEffectsError(tracker([{ kind: "note", text: "Shivering" }]))).toBeNull();
  });

  // Bug caught: a blank effect saved, then dropped on read, so the DM never learned why the level did nothing.
  it("names the level whose effect is not finished, and says what is missing", () => {
    expect(levelEffectsError(tracker([{ kind: "note", text: "" }]))).toMatch(/"Frozen" has an effect that is not finished: effects\[0\]\.text/);
  });

  // Bug caught: a half-valid list passed because the parser kept the readable effect and dropped the broken one.
  it("refuses a list where the parser left an effect out", () => {
    expect(levelEffectsError(tracker([{ kind: "note", text: "Cold" }, { kind: "nonsense" }]))).not.toBeNull();
  });
});
