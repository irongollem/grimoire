import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { Species } from "@/types/species.types";
import { scoreGear } from "@/test/wornScoreGear";
import { useCarryBurden } from "./useCarryBurden";

const state = vi.hoisted(() => ({ gear: null as unknown, on: null as unknown, ready: null as unknown, inventory: null as unknown, items: null as unknown, party: null as unknown, species: null as unknown }));

vi.mock("@/composables/rules/useOptionalRules", async () => {
  const { ref } = await import("vue");
  state.on = ref(true);
  return {
    useOptionalRules: () => ({ data: ref([]), suspense: async () => undefined }),
    isRuleEffectivelyEnabled: () => (state.on as { value: boolean }).value,
  };
});
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref } = await import("vue");
  state.ready = ref(true);
  state.inventory = ref([]);
  state.items = ref([]);
  state.gear = ref([]);
  return { useWornGear: () => ({ isReady: state.ready, inventory: state.inventory, items: state.items, wornGearFor: () => (state.gear as { value: unknown[] }).value }) };
});
vi.mock("@/composables/party/useParty", async () => {
  const { ref } = await import("vue");
  state.party = ref([]);
  return { useParty: () => ({ data: state.party, suspense: async () => undefined }) };
});
vi.mock("@/composables/rules/useSpecies", async () => {
  const { ref } = await import("vue");
  state.species = ref(new Map());
  return { useSpeciesByIds: () => ({ data: state.species, settled: async () => undefined }) };
});

const on = () => state.on as ReturnType<typeof ref<boolean>>;
const ready = () => state.ready as ReturnType<typeof ref<boolean>>;
const inventory = () => state.inventory as ReturnType<typeof ref<unknown[] | undefined>>;
const gear = () => state.gear as ReturnType<typeof ref<unknown[]>>;
const items = () => state.items as ReturnType<typeof ref<unknown[]>>;
const species = () => state.species as ReturnType<typeof ref<Map<string, Partial<Species>>>>;

const member = { id: "pm", str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ruleset: "2014" as const, carry_capacity_override: null, species_id: "human", subrace: null };
const carrying = (pounds: number) => {
  inventory().value = [{ id: "r", item_id: null, library_item_id: "anvil", quantity: 1, carried_by: "pm", location: "backpack", is_container: false, container_id: null }];
  items().value = [{ id: "anvil", weight: pounds, tags: [] }];
};

describe("useCarryBurden", () => {
  beforeEach(async () => {
    on().value = true;
    ready().value = true;
    species().value = new Map([["human", { id: "human", size: "medium", subraces: null }]]);
    carrying(120);
    // The weighing is loaded once the rule is on; a test that expects nothing must not pass for want of it.
    useCarryBurden();
    await vi.dynamicImportSettled();
  });

  // Bug caught: the capacity read the stored Strength, so a Belt of Giant Strength never raised what a character could carry before it was encumbered.
  it("weighs against the Strength an attuned belt sets", () => {
    const { burdenFor } = useCarryBurden();
    const weak = { ...member, str: 8 };
    carrying(50);
    expect(burdenFor(weak, [])).toBe("encumbered");
    gear().value = [scoreGear("Belt of Hill Giant Strength", "str", 21, true)];
    expect(burdenFor(weak, [])).toBe("unencumbered");
    gear().value = [scoreGear("Belt of Hill Giant Strength", "str", 21, false)];
    expect(burdenFor(weak, [])).toBe("encumbered");
    gear().value = [];
  });

  it("weighs the pack against the capacity the sheet shows", () => {
    const { burdenFor } = useCarryBurden();
    expect(burdenFor(member, [])).toBe("heavily_encumbered");
    carrying(20);
    expect(burdenFor(member, [])).toBe("unencumbered");
  });

  // Bug caught: the rule off but the pack still weighed, so a table without Encumbrance rolled at disadvantage.
  it("claims nothing when the table plays without the rule", () => {
    on().value = false;
    expect(useCarryBurden().burdenFor(member, [])).toBeUndefined();
  });

  // Bug caught: an inventory still loading read as an empty pack, which is light, and then flipped to heavy mid-roll.
  it("claims nothing while the inventory or its items have not loaded", () => {
    ready().value = false;
    expect(useCarryBurden().burdenFor(member, [])).toBeUndefined();
    ready().value = true;
    inventory().value = undefined;
    expect(useCarryBurden().burdenFor(member, [])).toBeUndefined();
  });

  // Bug caught: a species that has not loaded taken as Medium, so a Large character carrying a normal load is called heavy.
  it("claims nothing while the character's species has not loaded, and knows a Large one when it has", () => {
    species().value = new Map();
    expect(useCarryBurden().burdenFor(member, [])).toBeUndefined();
    species().value = new Map([["human", { id: "human", size: "large", subraces: null }]]);
    expect(useCarryBurden().burdenFor(member, [])).toBe("encumbered");
  });

  // Bug caught: a roll made before the weighing had loaded went without the burden, so a heavy character's concentration save was straight.
  it("answers once it has settled, which a roll waits for", async () => {
    // A fresh instance, as a roll made where no screen has weighed the pack yet gets.
    vi.resetModules();
    const carry = (await import("./useCarryBurden")).useCarryBurden();
    expect(carry.burdenFor(member, [])).toBeUndefined();
    await carry.settled();
    expect(carry.burdenFor(member, [])).toBe("heavily_encumbered");
  });

  it("weighs a character with no species as Medium", () => {
    expect(useCarryBurden().burdenFor({ ...member, species_id: null }, [])).toBe("heavily_encumbered");
  });
});
