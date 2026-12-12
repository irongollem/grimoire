import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const rpc = vi.fn();
const promptRoll = vi.fn();
vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) }, getCurrentUser: vi.fn() }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll }) }));
vi.mock("@tanstack/vue-query", async (orig) => ({
  ...(await orig<typeof import("@tanstack/vue-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (o: { mutationFn: (p: unknown) => Promise<unknown> }) => ({ mutateAsync: o.mutationFn }),
}));
// The crafter's rows: who is in the party, and what their classes grant.
const crew = vi.hoisted(() => ({ party: [] as unknown[], features: [] as unknown[] }));
vi.mock("@/composables/party/useParty", async () => {
  const { computed } = await import("vue");
  return { useParty: () => ({ data: computed(() => crew.party) }) };
});
vi.mock("@/composables/party/useJackOfAllTrades", () => ({
  useJackOfAllTrades: () => ({ features: { value: crew.features }, level: { value: 4 }, settled: () => Promise.resolve() }),
}));
// What the crafter wears reads with the inventory; this test is about the craft, so nothing is worn.
vi.mock("@/composables/party/useWornGear", async () => {
  const { computed } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => [], isReady: computed(() => true) }) };
});
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({}), useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({}) }));

import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { useAttemptCraft } from "./useCrafting";

function roll(natural: number, total: number) {
  promptRoll.mockResolvedValue({ total, breakdown: [{ val: natural, dropped: false }] });
}

function params(over: Record<string, unknown> = {}) {
  return {
    recipe: { dc: 12, campaign_id: "c" },
    outputs: [{ item_id: "dagger", library_item_id: null, base_library_item_id: null, quantity: 1 }],
    outputItemNames: { dagger: "Iron Dagger" },
    ingredientConsumption: [{ id: "r1", qty: 2 }, { id: "r2", qty: 1 }],
    primaryConsumption: [{ id: "r1", qty: 2 }],
    primaryInventoryItem: { id: "r1", item_id: "iron", library_item_id: null, base_library_item_id: null, name: "Iron Ingot", carried_by: "m", campaign_id: "c" },
    modifierBonuses: [],
    abilityMod: 0,
    profBonus: 0,
    hasTools: true,
    partyMemberId: "m",
    ...over,
  };
}

async function run(p: ReturnType<typeof params>) {
  // Set up inside a component, as the workbench has it: the crafter's grants are read through the app's context.
  let api!: { mutateAsync: (p: unknown) => Promise<{ outcome: string }> };
  mount(defineComponent({ setup() { api = useAttemptCraft() as unknown as typeof api; return () => h("div"); } }));
  return api.mutateAsync(p);
}

const crafter = (over: Record<string, unknown> = {}) => ({ id: "m", str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2, conditions: [], class_choices: {}, ...over });

beforeEach(() => {
  crew.party = [crafter()];
  crew.features = [];
  rpc.mockReset().mockResolvedValue({ error: null });
});

// A roll reads what the fight's events do to the character from a store, which a test of the roll holds empty.
beforeEach(() => {
  setActivePinia(createPinia());
});

describe("useAttemptCraft", () => {
  it("degrades the primary ingredient on a failure and spends nothing", async () => {
    roll(8, 8);
    expect((await run(params())).outcome).toBe("fail");
    expect(rpc).toHaveBeenCalledWith("craft_apply", expect.objectContaining({ p_outcome: "fail", p_ingredients: null, p_degrade: { id: "r1", qty: 2 } }));
  });

  it("makes no request on a failure when the recipe consumes nothing", async () => {
    roll(8, 8);
    await run(params({ primaryInventoryItem: null, primaryConsumption: [], ingredientConsumption: [] }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it("makes a plain success standard and a high roll Fine", async () => {
    roll(14, 14);
    await run(params());
    expect(rpc.mock.calls[0][1].p_success_rows[0]).not.toHaveProperty("quality");
    expect(rpc.mock.calls[0][1].p_degrade).toBeNull();
    rpc.mockClear();
    roll(20, 22);
    await run(params());
    expect(rpc.mock.calls[0][1].p_success_rows[0].quality).toBe("fine");
  });

  // Bug caught: the made item (or the ruined one) written with its entry alone, so a crafted Flame Tongue greatsword arrived
  // with no base and the database refused the whole craft.
  it("keeps the base on what is made and on the wreckage (#1359)", async () => {
    const flame = { item_id: null, library_item_id: "srd_flame_tongue", base_library_item_id: "srd_greatsword" };
    roll(14, 14);
    await run(params({ outputs: [{ ...flame, quantity: 1 }], outputItemNames: { "srd_flame_tongue@srd_greatsword": "Flame Tongue (Greatsword)" } }));
    expect(rpc.mock.calls[0][1].p_success_rows[0]).toMatchObject({ ...flame, name: "Flame Tongue (Greatsword)" });
    rpc.mockClear();
    roll(1, 1);
    await run(params({ primaryInventoryItem: { id: "r1", ...flame, name: "Flame Tongue", carried_by: "m", campaign_id: "c" } }));
    expect(rpc.mock.calls[0][1].p_ruined_row).toMatchObject(flame);
  });

  it("returns the wreckage under the plain name on a critical failure", async () => {
    roll(1, 1);
    expect((await run(params())).outcome).toBe("ruin");
    const args = rpc.mock.calls[0][1];
    expect(args.p_ingredients).toEqual([{ id: "r1", qty: 2 }]);
    expect(args.p_ruined_row.name).toBe("Iron Ingot");
    expect(args.p_degrade).toBeNull();
  });

  // context/features/items-spells-crafting.md "The attempt": success is total >= DC, a plain fail
  // misses by less than 5, ruin is a natural 1 or a miss of 5 or more. Recipe DC is 12 here.
  it.each([
    ["meeting the DC exactly", 12, 12, "success"],
    ["missing by 1", 11, 11, "fail"],
    ["missing by 4", 8, 8, "fail"],
    ["missing by 5", 7, 7, "ruin"],
    ["a natural 1 that still totals above the DC", 1, 25, "ruin"],
    ["a natural 2 that totals above the DC", 2, 25, "success"],
  ])("resolves %s as %s", async (_label, natural, total, outcome) => {
    roll(natural, total);
    expect((await run(params())).outcome).toBe(outcome);
  });

  it("rolls with disadvantage and adds ability, proficiency and every bonus once, when the tools are missing", async () => {
    roll(15, 15);
    const result = await run(params({ hasTools: false, abilityMod: 3, profBonus: 2, modifierBonuses: [1, -2] }));
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: ["disadvantage"], modifier: 4 }));
    expect(result).toMatchObject({ hasDisadvantage: true });
  });

  it("a craft by someone the party list does not hold is still the character's own roll, so it takes the player's pick", async () => {
    // Bug caught: the no-crafter path built its roll args without ownRoll, so a pick made on the chip was left standing after the craft.
    crew.party = [];
    roll(15, 15);
    await run(params({ hasTools: true }));
    expect(promptRoll.mock.calls[0][0].ownRoll).toBe(true);
  });

  it("rolls normally with the tools in the pack", async () => {
    roll(15, 15);
    const result = await run(params({ hasTools: true }));
    expect(promptRoll).toHaveBeenCalledWith(expect.objectContaining({ modes: [] }));
    expect(result).toMatchObject({ hasDisadvantage: false });
  });

  it("a poisoned crafter's check carries the disadvantage beside the missing tools'", async () => {
    // PHB 2014 "Poisoned": disadvantage on ability checks, and a craft is one. Bug caught: the craft roll ignored the crafter's conditions.
    crew.party = [crafter({ conditions: [{ name: "Poisoned" }] })];
    roll(15, 15);
    await run(params({ hasTools: false, ability: "int" }));
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage", "disadvantage"]);
    expect(promptRoll.mock.calls[0][0].reasons).toContain("Disadvantage: Poisoned");
  });

  it("scales a level effect on a craft by the class rows' levels, not member.level", async () => {
    // Bug caught: crafter.level (9, with unspent levels) used instead of the levels spent (4).
    crew.party = [crafter({ level: 9 })];
    crew.features = [{ feature: { id: "lv", name: "Artisan" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check" }, add: [{ kind: "level", of: "character" }] }] } }];
    roll(15, 15);
    await run(params({ abilityMod: 1, ability: "int" }));
    expect(promptRoll.mock.calls[0][0].modifier).toBe(1 + 4);
  });

  it("Jack of All Trades counts on a craft the crafter has no tool proficiency for, and not on one it has", async () => {
    // Bug caught: a proficient craft stated as unproficient, so a feature that only applies without proficiency was added on top.
    crew.features = [{ feature: { id: "j", name: "Jack" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check", unproficient_only: true }, add: [{ kind: "flat", value: 1 }] }] } }];
    roll(15, 15);
    await run(params({ ability: "int", profBonus: 0, abilityMod: 0 }));
    expect(promptRoll.mock.calls[0][0].modifier).toBe(1);
    promptRoll.mockClear();
    await run(params({ ability: "int", profBonus: 2, abilityMod: 0 }));
    expect(promptRoll.mock.calls[0][0].modifier).toBe(2);
  });

  it("a crafter the party list does not hold is judged by the tools alone", async () => {
    crew.party = [];
    roll(15, 15);
    await run(params({ hasTools: false }));
    expect(promptRoll.mock.calls[0][0].modes).toEqual(["disadvantage"]);
  });

  it("writes nothing when the player cancels the roll", async () => {
    promptRoll.mockResolvedValue(null);
    await expect(run(params())).rejects.toThrow("Roll cancelled");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("raises craft_apply's refusal instead of reporting a craft that did not happen", async () => {
    roll(15, 15);
    rpc.mockResolvedValue({ error: new Error("craft_apply refused") });
    await expect(run(params())).rejects.toThrow("craft_apply refused");
  });

  it("leaves no wreckage row on a plain failure, and makes no output on a ruin", async () => {
    roll(8, 8);
    await run(params());
    expect(rpc.mock.calls[0][1].p_ruined_row).toBeNull();
    rpc.mockClear();
    roll(1, 1);
    await run(params());
    expect(rpc.mock.calls[0][1].p_success_rows).toEqual([]);
  });

  it("returns no wreckage when a ruin consumed nothing", async () => {
    roll(1, 1);
    await run(params({ primaryInventoryItem: null, primaryConsumption: [], ingredientConsumption: [] }));
    expect(rpc.mock.calls[0][1].p_ruined_row).toBeNull();
  });
});
