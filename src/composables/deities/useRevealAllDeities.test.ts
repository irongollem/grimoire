import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import { useRevealAllDeities } from "@/composables/deities/useDeities";

describe("useRevealAllDeities (#1292 PR 6b)", () => {
  beforeEach(() => {
    fake.reset();
    const hidden = { audience: "nobody", audience_members: [] };
    fake.seed("deities", [
      { id: "d1", campaign_id: "c1", ...hidden },
      { id: "d-other", campaign_id: "c2", ...hidden },
    ]);
    fake.seed("pantheons", [{ id: "p1", campaign_id: "c1", ...hidden }]);
  });

  it("stores the party on this campaign's gods and pantheons, including when the campaign has no characters yet", async () => {
    let mutation!: ReturnType<typeof useRevealAllDeities>;
    mount(defineComponent({ setup() { mutation = useRevealAllDeities(); return () => null; } }), {
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    });
    await mutation.mutateAsync();
    await flushPromises();
    const deities = new Map(fake.rows("deities").map((row) => [row.id, row]));
    expect(deities.get("d1")).toMatchObject({ audience: "party", audience_members: [] });
    expect(deities.get("d-other")).toMatchObject({ audience: "nobody" });
    expect(fake.rows("pantheons")[0]).toMatchObject({ audience: "party", audience_members: [] });
  });
});
