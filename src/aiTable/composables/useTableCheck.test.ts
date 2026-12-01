import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
const gear = vi.hoisted(() => ({ ready: undefined as unknown as { value: boolean } }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([{ levels: 3 }]) }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({ features: [], ruleset: "2014" }) }) }));
vi.mock("@/composables/party/useWildshapeForm", () => ({ useWildshapeForm: () => ({ activeWildshape: ref(null), beastMonster: ref(null) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref: vueRef } = await import("vue");
  gear.ready = vueRef(false);
  return { useWornGear: () => ({ wornGearFor: () => [], isReady: gear.ready }) };
});

import { useTableCheck } from "./useTableCheck";

const member = { id: "m", class_choices: {}, conditions: [], saving_throw_proficiencies: [], proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 } as never;

describe("useTableCheck", () => {
  // Bug caught: the card showing a save without the ring while the inventory loads, and the player rolling on it.
  it("answers nothing until the worn gear is known", () => {
    const check = useTableCheck(() => member, () => ({ label: "Wisdom save", kind: "save", ability: "wis", skill: null }));
    expect(check.value).toBeNull();
    gear.ready.value = true;
    expect(check.value?.bonus).toBe(2);
  });
});
