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
});
