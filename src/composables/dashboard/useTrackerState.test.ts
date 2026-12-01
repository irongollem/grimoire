import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent } from "vue";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import { useApplyTrackerDelta, useTrackerStates } from "./useTrackerState";

beforeEach(() => fake.reset());

function mountTracker(client: QueryClient) {
  let apply!: ReturnType<typeof useApplyTrackerDelta>;
  mount(defineComponent({ setup() { useTrackerStates(); apply = useApplyTrackerDelta(); return () => null; } }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  return apply;
}

const row = { id: "t1", party_member_id: "pm1", campaign_id: "c1", rule_id: "r1", value: 2, updated_at: "2026-01-01T00:00:00Z" };

describe("a tracker's value", () => {
  // Bug caught: a second press added a second row for the same character and rule, so the level read the older one.
  it("is one row per character and rule, which a press changes in place", async () => {
    fake.seed("party_member_tracker_state", [row]);
    const apply = mountTracker(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await flushPromises();
    await apply({ partyMemberId: "pm1", ruleId: "r1", delta: 1, min: 0, max: 4 });
    expect(fake.rows("party_member_tracker_state").map((r) => [r.party_member_id, r.rule_id, r.value])).toEqual([["pm1", "r1", 3]]);
  });

  // Bug caught: the level moved but the character's `rule_effects` (read with the party) stayed, so rolls used the old level until a reload.
  it("makes the party and the player's characters read again, since the level is on the member", async () => {
    fake.seed("party_member_tracker_state", [row]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidated: unknown[] = [];
    const original = client.invalidateQueries.bind(client);
    client.invalidateQueries = ((filters?: { queryKey?: unknown[] }) => { invalidated.push(filters?.queryKey?.[0]); return original(filters); }) as typeof client.invalidateQueries;
    const apply = mountTracker(client);
    await flushPromises();
    await apply({ partyMemberId: "pm1", ruleId: "r1", delta: 1, min: 0, max: 4 });
    expect(invalidated).toEqual(expect.arrayContaining(["tracker_state", "party", "my-characters"]));
  });
});
