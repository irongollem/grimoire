import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { VueQueryPlugin, QueryClient } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "me" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

import { useRevealAllRecipes } from "./useCrafting";

beforeEach(() => fake.reset());

describe("useRevealAllRecipes", () => {
  // Bug: "Reveal All" wrote a list of today's player ids, so a character who joined later never saw the recipes
  // (#1292: the party is stored as itself, `audience = 'party'`, with no member list).
  it("shows every recipe of this campaign to the party itself, and leaves another campaign's recipes alone", async () => {
    fake.seed("crafting_recipes", [
      { id: "r1", campaign_id: "c1", audience: "nobody", audience_members: [] },
      { id: "r2", campaign_id: "c1", audience: "members", audience_members: ["p1"] },
      { id: "r3", campaign_id: "c2", audience: "nobody", audience_members: [] },
    ]);
    let mutation!: ReturnType<typeof useRevealAllRecipes>;
    mount(defineComponent({ setup() { mutation = useRevealAllRecipes(); return () => null; } }), {
      global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
    });
    await mutation.mutateAsync();
    expect(fake.rows("crafting_recipes").map((r) => [r.id, r.audience, r.audience_members])).toEqual([
      ["r1", "party", []],
      ["r2", "party", []],
      ["r3", "nobody", []],
    ]);
  });
});
