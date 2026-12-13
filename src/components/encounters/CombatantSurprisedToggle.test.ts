// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunCombatant } from "@/types/encounter.types";
import CombatantSurprisedToggle from "./CombatantSurprisedToggle.vue";

const store = vi.hoisted(() => ({ round: 1, toggleSurprised: vi.fn() }));
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => store }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  store.round = 1;
});

const c = (surprised?: boolean) => ({ instance_id: "g", type: "monster", name: "Goblin", surprised }) as unknown as RunCombatant;
const mountToggle = (combatant: RunCombatant, variant?: "chip" | "button") =>
  mount(CombatantSurprisedToggle, { props: { combatant, variant } });

describe("CombatantSurprisedToggle", () => {
  it("is offered in round 1 and toggles the creature", async () => {
    const w = mountToggle(c());
    await w.get("button").trigger("click");
    expect(store.toggleSurprised).toHaveBeenCalledWith("g");
  });

  // Surprise is decided at the top of the fight; offering it later would let a stray tap rewrite round 1.
  it("is not offered after round 1", () => {
    store.round = 2;
    expect(mountToggle(c()).find("button").exists()).toBe(false);
  });

  // Without this a creature marked surprised in round 1 could never be cleared.
  it("a surprised creature can still be cleared in a later round", async () => {
    store.round = 4;
    const w = mountToggle(c(true), "button");
    expect(w.text()).toContain("Surprised");
    await w.get("button").trigger("click");
    expect(store.toggleSurprised).toHaveBeenCalledWith("g");
  });
});
