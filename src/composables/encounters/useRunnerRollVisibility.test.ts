import { beforeEach, describe, expect, it } from "vitest";
import { useRunnerRollVisibility } from "./useRunnerRollVisibility";

describe("useRunnerRollVisibility", () => {
  beforeEach(() => {
    useRunnerRollVisibility().hidden.value = false;
  });

  // Bug caught: two components each holding their own copy, so the chip and the roller disagree.
  it("is one shared state: a toggle through one handle shows in another", () => {
    const a = useRunnerRollVisibility();
    const b = useRunnerRollVisibility();
    a.toggle();
    expect(b.hidden.value).toBe(true);
    b.toggle();
    expect(a.hidden.value).toBe(false);
  });

  // Bug caught: the state lost when the chip or the screen is left, so the next turn posts what the DM meant to hide.
  it("is written to device storage, not just memory", async () => {
    useRunnerRollVisibility().toggle();
    await Promise.resolve();
    expect(window.localStorage.getItem("grimoire:runner-rolls-hidden")).toBe("true");
  });
});
