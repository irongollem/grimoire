import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, defineComponent, h } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { User } from "@supabase/supabase-js";
import type { Campaign } from "@/types/campaign.types";
import type { PartyMember } from "@/types/party.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useSoloPlaceMap } from "./useSoloPlaceMap";

function mountWith<T>(setup: () => T): T {
  let out!: T;
  const app = createApp(
    defineComponent({
      setup() {
        out = setup();
        return () => h("div");
      },
    }),
  );
  app.use(VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) });
  app.mount(document.createElement("div"));
  return out;
}

const place = (id: string, over: Record<string, unknown> = {}) => ({
  id, campaign_id: "c1", user_id: "u1", name: id, parent_id: null, location_type: "building", map_url: null, map_layer_url: null, ...over,
});

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  useAuthStore().user = { id: "u1" } as User;
  useCampaignStore().activeCampaignId = "c1";
  useCampaignStore().activeCampaign = { id: "c1", user_id: "u1", name: "Sugarwell" } as Campaign;
});

const mapOf = (placeId: string | null) =>
  mountWith(() => useSoloPlaceMap({ placeId: () => placeId, member: () => ({ id: "m1" }) as PartyMember, busy: () => false, onGo: () => {} }));

describe("useSoloPlaceMap: which map", () => {
  // Bug caught: a mapped ancestor lending its map to a place its map does not trace, so the token stood on a picture
  // of somewhere else (the old climb through every ancestor).
  it("shows no map for a place under a mapped site that does not trace it", async () => {
    fake.seed("locations", [place("tower", { location_type: "building", map_layer_url: "https://x/tower.webp" }), place("cellar", { parent_id: "tower", location_type: "room" })]);
    const r = mapOf("cellar");
    await vi.waitFor(() => expect(r.hasMap.value).not.toBeNull());
    expect(r.hasMap.value).toBe(false);
  });

  // Bug caught: a traced room losing its map, because only the place's own layer was looked at.
  it("shows the site's map for a room the site traces", async () => {
    fake.seed("locations", [place("tower", { map_layer_url: "https://x/tower.webp" }), place("cellar", { parent_id: "tower", location_type: "room" })]);
    fake.seed("location_map_regions", [{ id: "r1", site_location_id: "tower", space_location_id: "cellar", region_role: "space" }]);
    const r = mapOf("cellar");
    await vi.waitFor(() => expect(r.hasMap.value).toBe(true));
    expect(r.site.value?.id).toBe("tower");
  });

  // Bug caught: hiding the map box on a guess before the tracing read has come back.
  it("says nothing until the places and the tracing are read", () => {
    expect(mapOf("cellar").hasMap.value).toBeNull();
  });
});
