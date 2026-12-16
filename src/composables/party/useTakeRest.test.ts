import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { useTakeRest } from "./useTakeRest";
import type { PartyMember } from "@/types/party.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const state = vi.hoisted(() => ({ testRun: false, slow: false }));
const usage = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: usage.count }));
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/encounters/useTestRun", () => ({ useTestRun: () => ({ active: () => state.testRun, sheets: (s: unknown) => s }) }));
vi.mock("@/composables/party/useHpMax", async () => ({ HP_MAX_UNKNOWN: "not loaded", ...(await import("@/test/hpMaxFake")).hpMaxFake() }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({
  useOptionalRules: () => ({ data: { value: [] } }),
  isRuleEffectivelyEnabled: () => state.slow,
}));

const hero = (over: Partial<PartyMember> = {}) =>
  ({ id: "pm1", ruleset: "2014", max_hp: 30, current_hp: 10, conditions: [], wildshapes_used: 0, ...over }) as unknown as PartyMember;

function seam() {
  let api!: ReturnType<typeof useTakeRest>;
  mount(defineComponent({ setup() { api = useTakeRest(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { mutations: { retry: false } } }) }]] },
  });
  return api;
}

const rpcCalls = () => fake.calls.filter((c) => c.kind === "rpc");
const row = () => fake.rows("party_members")[0];

beforeEach(() => {
  state.testRun = false;
  state.slow = false;
  fake.reset();
  fake.seed("party_members", [{ ...hero() }]);
  fake.onRpc("take_spellcasting_rest", () => ({ items_recharged: [] }));
});

describe("useTakeRest", () => {
  // Bug caught: a refused rest still writing the sheet.
  it("reports a refused rest and leaves the sheet alone", async () => {
    fake.failNext("take_spellcasting_rest", { message: "Access denied" });
    const outcome = await seam().takeRest(hero({ temp_hp: 4 }), "long");
    await flushPromises();
    expect(outcome.status).toBe("rest-refused");
    expect(fake.calls.filter((c) => c.kind === "table")).toEqual([]);
  });

  // Bug caught: a taken rest reported as refused, so the caller takes it again.
  it("reports a taken rest whose sheet write fails, having rested once", async () => {
    fake.failNext("party_members", { message: "offline" });
    const outcome = await seam().takeRest(hero(), "long");
    expect(outcome.status).toBe("sheet-not-saved");
    expect(rpcCalls()).toHaveLength(1);
  });

  // Bug caught: the party's long rest healing to the maximum of the Exhaustion level slept at.
  it("writes the maximum left after Exhaustion eases on a plain long rest", async () => {
    const outcome = await seam().takeRest(hero({ conditions: [{ name: "Exhaustion", level: 4 }] as never }), "long");
    expect(outcome.status).toBe("rested");
    expect(row()).toMatchObject({ current_hp: 30 });
  });

  // Bug caught: a downed hero resting back to full HP and staying Unconscious.
  it("wakes a hero the rest heals from 0", async () => {
    const downed = hero({ current_hp: 0, death_save_failures: 1, conditions: [{ name: "Unconscious" }] as never });
    fake.reset();
    fake.seed("party_members", [{ ...downed }]);
    fake.onRpc("take_spellcasting_rest", () => ({ items_recharged: [] }));
    await seam().takeRest(downed, "long");
    expect(row()).toMatchObject({ current_hp: 30, conditions: [], death_save_failures: 0 });
  });

  // Bug caught: any rest, the sheet's short one included, wiping three failed saves and raising the dead.
  it.each(["short", "long"] as const)("refuses a dead hero a %s rest and writes nothing", async (rest) => {
    const outcome = await seam().takeRest(hero({ current_hp: 0, death_save_failures: 3 }), rest, { hitDice: { c1: 1 }, healing: 5 });
    expect(outcome.status).toBe("rest-refused");
    expect(rpcCalls()).toHaveLength(0);
    expect(fake.calls.filter((c) => c.kind === "table")).toEqual([]);
  });

  // Bug caught: the wrong rest named, or a refused rest counted as taken.
  it.each([["short", "rest_short"], ["long", "rest_long"]] as const)("counts a %s rest as %s once it is taken, and not a refused one", async (rest, name) => {
    usage.count.mockClear();
    await seam().takeRest(hero({ current_hp: 0, death_save_failures: 3 }), rest, { hitDice: {}, healing: 0 });
    expect(usage.count).not.toHaveBeenCalled();
    await seam().takeRest(hero(), rest, { hitDice: {}, healing: 0 });
    expect(usage.count.mock.calls).toEqual([["action", name]]);
  });

  // Bug caught: a rest answering the DM's call running even after somebody else took it.
  it("asks the server to run only if still called when it answers a call", async () => {
    await seam().takeRest(hero(), "short", { hitDice: {}, healing: 0 }, { onlyIfCalled: true });
    expect(JSON.stringify(rpcCalls()[0])).toContain('"p_only_if_called":true');
  });

  // Bug caught: a rest without dice healing in full under Slow Natural Healing, or on a short rest.
  it.each([["long", true], ["short", false]] as const)("heals nothing without dice on a %s rest (slow healing %s)", async (rest, slow) => {
    state.slow = slow;
    await seam().takeRest(hero(), rest);
    expect(row()).toMatchObject({ current_hp: 10 });
  });

  // Bug caught: a test run spending a real rest on a real sheet.
  it("does not call the server during a test run", async () => {
    state.testRun = true;
    await seam().takeRest(hero(), "long");
    expect(rpcCalls()).toEqual([]);
  });
});
