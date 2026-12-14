import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
const campaign = vi.hoisted(() => ({ activeCampaignId: "c-1" as string | null }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));

import { useBareNpcCandidates } from "./useBareNpcs";

enableAutoUnmount(afterEach);

async function run() {
  let query!: ReturnType<typeof useBareNpcCandidates>;
  const Host = defineComponent({
    setup() {
      query = useBareNpcCandidates();
      return () => null;
    },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(Host, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  await flushPromises();
  return query;
}

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  campaign_id: "c-1",
  name: id,
  stat_block: null,
  portrait_url: null,
  linked_monster_id: null,
  ...over,
});

beforeEach(() => {
  fake.reset();
  campaign.activeCampaignId = "c-1";
});

describe("useBareNpcCandidates", () => {
  it("returns another campaign's NPC, or one with a stat block, portrait or monster", async () => {
    fake.seed("npcs", [
      row("bare"),
      row("elsewhere", { campaign_id: "c-2" }),
      row("statted", { stat_block: {} }),
      row("pictured", { portrait_url: "u" }),
      row("linked", { linked_monster_id: "srd_owlbear" }),
    ]);
    const query = await run();
    expect(query.data.value?.map((npc) => npc.id)).toEqual(["bare"]);
  });

  it("reports a failed read as an empty list", async () => {
    fake.failNext("npcs", { message: "boom" });
    const query = await run();
    expect(query.isError.value).toBe(true);
    expect(query.data.value).toBeUndefined();
  });

  it("reads without a campaign", async () => {
    campaign.activeCampaignId = null;
    const query = await run();
    expect(fake.calls).toEqual([]);
    expect(query.isError.value).toBe(false);
  });
});
