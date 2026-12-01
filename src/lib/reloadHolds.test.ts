import { describe, expect, it } from "vitest";
import { holdReloadWhile, reloadIsHeld } from "./reloadHolds";

describe("reload holds", () => {
  // Bug: the first quiet holder answered for all of them, so a voice was cut off while the music was silent.
  it("any live holder holds, and only while it is live", () => {
    let voice = true;
    const quiet = holdReloadWhile(() => false);
    const speaking = holdReloadWhile(() => voice);
    expect(reloadIsHeld()).toBe(true);
    voice = false;
    expect(reloadIsHeld()).toBe(false);
    quiet();
    speaking();
  });

  // Bug: a closed page went on holding every later build back.
  it("a released holder no longer holds", () => {
    const release = holdReloadWhile(() => true);
    release();
    expect(reloadIsHeld()).toBe(false);
  });
});
