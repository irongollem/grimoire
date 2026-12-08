import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { flushPromises } from "@vue/test-utils";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { useCampaignStore } from "@/stores/campaign";
import { useAddAcquaintance, useCharacterAcquaintances, useRemoveAcquaintance } from "./useCharacterAcquaintances";

function mountWith<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(defineComponent({ setup() { out = setup(); return () => h("div"); } }));
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  app.mount(document.createElement("div"));
  return out;
}

const row = (id: string, campaign: string, npc = "n1", member = "m1") => ({ id, campaign_id: campaign, npc_id: npc, party_member_id: member, created_at: "2026-12-08T10:00:00Z" });

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
});

describe("useCharacterAcquaintances", () => {
  // Bug caught: a read without the campaign filter returning another campaign's marks (RLS is a ceiling, not a filter).
  it("reads only the active campaign's rows", async () => {
    fake.seed("character_acquaintances", [row("a1", "c1"), row("a2", "c2", "n2")]);
    const q = mountWith(() => useCharacterAcquaintances());
    await vi.waitFor(() => expect(q.data.value).toBeDefined());
    expect(q.data.value!.map((r) => r.id)).toEqual(["a1"]);
  });

  // Bug caught: the error dropped, so a failed read looks like "nobody knows anyone".
  it("throws a failed read", async () => {
    fake.failNext("character_acquaintances", { message: "boom" });
    const q = mountWith(() => useCharacterAcquaintances());
    await vi.waitFor(() => expect(q.isError.value).toBe(true));
    expect(q.error.value?.message).toBe("boom");
  });

  // Bug caught: the pair written with the wrong ids or without the campaign.
  it("adds a pair in the active campaign", async () => {
    const add = mountWith(() => useAddAcquaintance());
    await add.mutateAsync({ npcId: "n9", partyMemberId: "m3" });
    expect(fake.rows("character_acquaintances")).toMatchObject([{ campaign_id: "c1", npc_id: "n9", party_member_id: "m3" }]);
  });

  // Bug caught: removing deleting every row, or none.
  it("removes just the one row", async () => {
    fake.seed("character_acquaintances", [row("a1", "c1"), row("a2", "c1", "n2")]);
    const rm = mountWith(() => useRemoveAcquaintance());
    await rm.mutateAsync("a1");
    await flushPromises();
    expect(fake.rows("character_acquaintances").map((r) => r.id)).toEqual(["a2"]);
  });
});
