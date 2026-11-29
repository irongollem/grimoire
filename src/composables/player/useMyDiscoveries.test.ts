import { describe, it, expect, vi, beforeEach } from "vitest";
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
import { useMyDiscoveries } from "./useMyDiscoveries";

function mountWith<T>(qc: QueryClient, setup: () => T): T {
  let out!: T;
  const app = createApp(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
  );
  app.use(VueQueryPlugin, { queryClient: qc });
  app.mount(document.createElement("div"));
  return out;
}

const newQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
});

describe("useMyDiscoveries", () => {
  // Fails if the read is scoped to the wrong campaign or returns something other than the RPC's rows.
  it("asks for the active campaign and returns the rows", async () => {
    useCampaignStore().activeCampaignId = "c1";
    const rows = [{ kind: "npc", entity_id: "n1", discovered_at: "2026-11-01T00:00:00Z" }];
    fake.onRpc("get_my_discoveries", () => rows);
    const q = mountWith(newQc(), () => useMyDiscoveries());
    await flushPromises();
    expect(q.data.value).toEqual(rows);
    expect(fake.calls.filter((c) => c.target === "get_my_discoveries").map((c) => c.payload)).toEqual([{ p_campaign_id: "c1" }]);
  });

  // Fails if an error is swallowed into "no discoveries" (a dot that silently never lights).
  it("throws the error", async () => {
    useCampaignStore().activeCampaignId = "c1";
    fake.failNext("get_my_discoveries", { message: "boom" });
    const q = mountWith(newQc(), () => useMyDiscoveries());
    await flushPromises();
    expect(q.isError.value).toBe(true);
  });

  // Fails if the read fires with no campaign (an RPC with a null id).
  it("is disabled without a campaign", async () => {
    useCampaignStore().activeCampaignId = null;
    const q = mountWith(newQc(), () => useMyDiscoveries());
    await flushPromises();
    expect(q.fetchStatus.value).toBe("idle");
    expect(fake.calls).toEqual([]);
  });
});
