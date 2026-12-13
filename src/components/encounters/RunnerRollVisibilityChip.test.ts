// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import RunnerRollVisibilityChip from "./RunnerRollVisibilityChip.vue";
import { useRunnerRollVisibility } from "@/composables/encounters/useRunnerRollVisibility";

describe("RunnerRollVisibilityChip", () => {
  beforeEach(() => {
    useRunnerRollVisibility().hidden.value = false;
  });

  // Bug caught: a chip that says hidden while rolls post (or the reverse); label, aria-pressed and the shared state must move together.
  it("flips the shared state on press and its label and aria-pressed follow", async () => {
    const w = mount(RunnerRollVisibilityChip);
    const chip = () => w.get("[data-testid='roll-visibility']");
    expect(chip().text()).toBe("Players see rolls");
    expect(chip().attributes("aria-pressed")).toBe("false");
    await chip().trigger("click");
    expect(useRunnerRollVisibility().hidden.value).toBe(true);
    expect(chip().text()).toBe("Rolls hidden");
    expect(chip().attributes("aria-pressed")).toBe("true");
    await chip().trigger("click");
    expect(useRunnerRollVisibility().hidden.value).toBe(false);
    expect(chip().text()).toBe("Players see rolls");
  });

  // Bug caught: state held in the chip, so leaving and returning to the screen reset it and the next roll posted.
  it("keeps the state when the chip is unmounted and mounted again", async () => {
    const first = mount(RunnerRollVisibilityChip);
    await first.get("[data-testid='roll-visibility']").trigger("click");
    first.unmount();
    const second = mount(RunnerRollVisibilityChip);
    expect(second.get("[data-testid='roll-visibility']").text()).toBe("Rolls hidden");
  });
});
