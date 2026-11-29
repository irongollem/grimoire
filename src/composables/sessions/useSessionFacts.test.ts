import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c-1" }) }));

import { useSessionFacts, useUnsortedCount } from "./useSessionFacts";

function mountWith<T>(make: () => T): T {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let value!: T;
  mount(
    defineComponent({
      setup() {
        value = make();
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } },
  );
  return value;
}

const row = (id: string, over: Record<string, unknown>) => ({
  id, campaign_id: "c-1", npc_id: null, location_id: null, document_id: null, party_member_id: "m1", session_id: null, ...over,
});

describe("useUnsortedCount", () => {
  beforeEach(() => fake.reset());

  it("counts distinct people, places and handouts in one request, not one row per character", async () => {
    fake.seed("reveals", [
      // One NPC shown to two characters is one thing.
      row("r1", { npc_id: "n1" }),
      row("r2", { npc_id: "n1", party_member_id: "m2" }),
      row("r3", { location_id: "l1" }),
      row("r4", { document_id: "h1" }),
      // Filed under a session, and another campaign's: neither counts.
      row("r5", { npc_id: "n2", session_id: "s1" }),
      row("r6", { location_id: "l9", campaign_id: "c-2" }),
    ]);
    const query = mountWith(() => useUnsortedCount());
    await flushPromises();
    expect(query.data.value).toBe(3);
    expect(fake.calls.filter((c) => c.target === "reveals")).toHaveLength(1);
  });
});

describe("useSessionFacts", () => {
  beforeEach(() => fake.reset());

  it("counts only people met per session, not the places and handouts of the same session", async () => {
    fake.seed("reveals", [
      row("r1", { npc_id: "n1", session_id: "s1" }),
      row("r2", { npc_id: "n1", session_id: "s1", party_member_id: "m2" }),
      row("r3", { location_id: "l1", session_id: "s1" }),
      row("r4", { document_id: "h1", session_id: "s1" }),
    ]);
    const facts = mountWith(() => useSessionFacts());
    await flushPromises();
    expect(facts.value.get("s1")).toEqual({ people: 1, encounters: 0 });
  });
});
