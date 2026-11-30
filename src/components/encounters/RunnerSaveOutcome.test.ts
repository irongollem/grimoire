// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RunnerSaveOutcome from "./RunnerSaveOutcome.vue";
import type { SaveTargetResult } from "@/composables/encounters/useActionResolution";

const result = (over: Partial<SaveTargetResult>): SaveTargetResult => ({
  target: { instance_id: "g", name: "Goblin" } as never, ability: "dex", dc: 13, bonus: 2, mode: "normal", reasons: [], offers: [],
  coverBonus: 0, autoFail: false, natural: 9, total: 11, success: false, roll: null, ...over,
});

describe("RunnerSaveOutcome", () => {
  // Bug caught: a save rolled at disadvantage that the DM only learns of from the dice.
  it("says why a target's save was rolled at disadvantage", () => {
    const w = mount(RunnerSaveOutcome, { props: { results: [result({ mode: "disadvantage", reasons: ["Restrained"] })] } });
    expect(w.get("[data-testid='save-mode']").text()).toBe("Disadvantage · Restrained");
  });

  it("says nothing for a plain save", () => {
    const w = mount(RunnerSaveOutcome, { props: { results: [result({})] } });
    expect(w.find("[data-testid='save-mode']").exists()).toBe(false);
  });
});
