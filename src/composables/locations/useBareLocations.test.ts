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

import { useBareLocationCandidates } from "./useBareLocations";

enableAutoUnmount(afterEach);

async function run() {
  let query!: ReturnType<typeof useBareLocationCandidates>;
  const Host = defineComponent({
    setup() {
      query = useBareLocationCandidates();
      return () => null;
    },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(Host, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  await flushPromises();
  return query;
}

beforeEach(() => {
  fake.reset();
  campaign.activeCampaignId = "c-1";
});

describe("useBareLocationCandidates", () => {
  it("returns another campaign's place", async () => {
    fake.seed("locations", [
      { id: "mine", campaign_id: "c-1" },
      { id: "elsewhere", campaign_id: "c-2" },
    ]);
    const query = await run();
    expect(query.data.value?.map((place) => place.id)).toEqual(["mine"]);
  });

  it("reports a failed read as an empty list", async () => {
    fake.failNext("locations", { message: "boom" });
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
