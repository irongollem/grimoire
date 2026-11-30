import { defineComponent, h, ref } from "vue";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyMember } from "@/types/party.types";

const g = vi.hoisted(() => ({
  features: undefined as unknown,
  level: undefined as number | undefined,
  landed: false,
  started: vi.fn(),
  stopped: vi.fn(),
}));

vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/composables/party/useJackOfAllTrades", async () => {
  const { computed, onScopeDispose } = await import("vue");
  return {
    useJackOfAllTrades: () => {
      g.started();
      onScopeDispose(() => g.stopped());
      return {
        features: computed(() => (g.landed ? g.features : undefined)),
        level: computed(() => (g.landed ? g.level : undefined)),
        settled: () => { g.landed = true; return Promise.resolve(); },
      };
    },
  };
});

import { useRollsAtTheRoll } from "./useRollsAtTheRoll";

const member = { id: "pm", class_choices: {}, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [] } as unknown as PartyMember;
const levelBonus = { feature: { id: "lv", name: "Scholar" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack" }, add: [{ kind: "level", of: "character" }] }] } };

function host() {
  let withRolls!: ReturnType<typeof useRollsAtTheRoll>;
  mount(defineComponent({ setup() { withRolls = useRollsAtTheRoll(); return () => h("div", ref(0).value); } }));
  return withRolls;
}

beforeEach(() => {
  vi.clearAllMocks();
  g.landed = false;
  g.features = [levelBonus];
  g.level = 4;
});

describe("useRollsAtTheRoll", () => {
  it("reads nothing until a roll is made", () => {
    // Bug caught: a caller mounted at boot started the grants read when it was set up.
    host();
    expect(g.started).not.toHaveBeenCalled();
  });

  it("waits for the grants, so the roll sees the features that load, and their level", async () => {
    // Bug caught: the roll scored on the stand-in while the rows load (no features, no level), a total the chat keeps.
    const rolls = await host()(member, async (r) => r.attack().bonus);
    expect(rolls).toBe(4);
  });

  it("stops reading when the roll is done, even when it throws", async () => {
    // Bug caught: the observers of a one-off roll left running for the life of the page.
    await host()(member, async () => 1);
    expect(g.stopped).toHaveBeenCalledTimes(1);
    await expect(host()(member, async () => { throw new Error("cancelled"); })).rejects.toThrow("cancelled");
    expect(g.stopped).toHaveBeenCalledTimes(2);
  });

  it("refuses to be set up outside a component, where no app context can carry the queries", () => {
    expect(() => useRollsAtTheRoll()).toThrow("component");
  });
});
