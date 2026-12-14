// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RunnerRollBanner from "./RunnerRollBanner.vue";

const base = { total: 9, label: "Stealth", modifier: 6, d20: 3, isCrit: false, isFumble: false };

describe("RunnerRollBanner", () => {
  // Bug caught: the DM never seeing why a roll was at disadvantage.
  it("shows why the d20 was rolled as it was", () => {
    const w = mount(RunnerRollBanner, { props: { lastCheck: { ...base, note: "Disadvantage · Poisoned" } }, global: { stubs: { DiceResult: true } } });
    expect(w.get("[data-testid='roll-note']").text()).toBe("Disadvantage · Poisoned");
  });

  it("shows no note line for a roll nothing touched", () => {
    const w = mount(RunnerRollBanner, { props: { lastCheck: { ...base, note: null } }, global: { stubs: { DiceResult: true } } });
    expect(w.find("[data-testid='roll-note']").exists()).toBe(false);
  });

  // Bug caught: a hidden roll shown like any other, so the DM cannot tell which results the table never saw.
  it("marks a roll made hidden, and only that one", () => {
    const stubs = { global: { stubs: { DiceResult: true } } };
    expect(mount(RunnerRollBanner, { props: { lastCheck: { ...base, hidden: true } }, ...stubs }).find("[data-testid='hidden-tag']").exists()).toBe(true);
    expect(mount(RunnerRollBanner, { props: { lastCheck: { ...base, hidden: false } }, ...stubs }).find("[data-testid='hidden-tag']").exists()).toBe(false);
  });

  // Bug caught: the tag read live from the chip, so switching rolls back to visible erased the mark from a roll that was never posted.
  it("keeps its tag after the visibility switch is turned back", async () => {
    const { useRunnerRollVisibility } = await import("@/composables/encounters/useRunnerRollVisibility");
    const w = mount(RunnerRollBanner, { props: { lastCheck: { ...base, hidden: true } }, global: { stubs: { DiceResult: true } } });
    useRunnerRollVisibility().hidden.value = false;
    await w.vm.$nextTick();
    expect(w.find("[data-testid='hidden-tag']").exists()).toBe(true);
  });
});
