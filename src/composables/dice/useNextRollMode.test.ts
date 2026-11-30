import { beforeEach, describe, expect, it } from "vitest";
import {
  markRollModeHintSeen,
  nextRollMode,
  rollModeHintSeen,
  setNextRollMode,
  takePickedMode,
  restorePickedMode,
} from "./useNextRollMode";

describe("next roll mode", () => {
  beforeEach(() => {
    setNextRollMode("normal");
    localStorage.clear();
  });

  it("hands over the pick once, then returns to normal", () => {
    setNextRollMode("advantage");
    expect(takePickedMode()).toBe("advantage");
    expect(nextRollMode.value).toBe("normal");
    expect(takePickedMode()).toBe("normal");
  });

  it("gives a pick back for a roll that was cancelled", () => {
    setNextRollMode("advantage");
    const picked = takePickedMode();
    restorePickedMode(picked);
    expect(nextRollMode.value).toBe("advantage");
  });

  it("remembers that the long-press tip was shown", () => {
    expect(rollModeHintSeen()).toBe(false);
    markRollModeHintSeen();
    expect(rollModeHintSeen()).toBe(true);
  });
});
