import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import { useCampaignLevelGrants, useGrantLevelToParty, useGrantLevels, useTakeBackLevel } from "./useLevelGrants";

function inApp<T>(setup: () => T) {
  let result!: T;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  mount(
    defineComponent({
      setup() {
        result = setup();
        return () => h("div");
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return { result, queryClient };
}

beforeEach(() => fake.reset());

describe("useGrantLevels", () => {
  // Bug: a grant with no count given a default of nothing, so "Give a level" would do nothing.
  it("gives one level unless told how many", async () => {
    fake.onRpc("grant_levels", () => null);
    const { result } = inApp(() => useGrantLevels());
    await result.mutateAsync({ memberId: "m1" });
    await result.mutateAsync({ memberId: "m2", count: 3 });
    expect(fake.calls.filter((c) => c.target === "grant_levels").map((c) => c.payload)).toEqual([
      { p_member_id: "m1", p_count: 1 },
      { p_member_id: "m2", p_count: 3 },
    ]);
  });

  // Bug: a refused grant read as success, so the DM saw a toast for a level nobody got.
  it("throws the database's refusal", async () => {
    fake.failNext("grant_levels", { message: "Not authorized" });
    const { result } = inApp(() => useGrantLevels());
    await expect(result.mutateAsync({ memberId: "m1" })).rejects.toMatchObject({ message: "Not authorized" });
  });

  // Bug: the roster kept showing the old level until a reload.
  it("refreshes the party and the player's characters", async () => {
    fake.onRpc("grant_levels", () => null);
    const { result, queryClient } = inApp(() => useGrantLevels());
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await result.mutateAsync({ memberId: "m1" });
    expect(spy.mock.calls.map(([filters]) => (filters as { queryKey: readonly unknown[] }).queryKey[0])).toEqual(expect.arrayContaining(["party", "my-characters"]));
  });
});

describe("useGrantLevelToParty", () => {
  it("passes the campaign and resolves to how many were given a level", async () => {
    fake.onRpc("grant_level_to_party", () => 4);
    const { result } = inApp(() => useGrantLevelToParty());
    expect(await result.mutateAsync("c1")).toBe(4);
    expect(fake.calls.at(-1)?.payload).toEqual({ p_campaign_id: "c1" });
  });
});

describe("useTakeBackLevel", () => {
  it("throws the database's refusal, so a spent level is not reported as taken back", async () => {
    fake.failNext("take_back_level", { message: "Nothing to take back" });
    const { result } = inApp(() => useTakeBackLevel());
    await expect(result.mutateAsync("m1")).rejects.toMatchObject({ message: "Nothing to take back" });
  });
});

describe("useCampaignLevelGrants", () => {
  it("reads the DM's grants scoped to the campaign in the query, and says nothing when the read fails", async () => {
    fake.seed("level_grants", []);
    const { result } = inApp(() => useCampaignLevelGrants());
    await flushPromises();
    const call = fake.calls.find((c) => c.target === "level_grants");
    expect(call?.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ column: "source", value: "dm" }),
        expect.objectContaining({ column: "party_members.campaign_id", value: "c1" }),
      ]),
    );
    expect(result.data.value).toEqual([]);
  });

  it("surfaces a failed read as an error, not as an empty history", async () => {
    fake.failNext("level_grants", { message: "denied" });
    const { result } = inApp(() => useCampaignLevelGrants());
    await flushPromises();
    expect(result.isError.value).toBe(true);
  });
});
