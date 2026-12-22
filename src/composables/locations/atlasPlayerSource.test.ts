import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { playerAtlasSource } from "./atlasPlayerSource";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

function run<T>(use: () => T) {
  let result!: T;
  const Host = defineComponent({
    setup() {
      result = use();
      return () => h("div");
    },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(Host, { global: { plugins: [[VueQueryPlugin, { queryClient }]] } });
  return result;
}

const revealed = [{ id: "town", name: "Town", parent_id: null }];
const standAt = (id: string) => {
  useCampaignStore().activeCampaign = { id: "c1", current_location_id: id } as unknown as Campaign;
};

beforeEach(() => {
  setActivePinia(createPinia());
  fake.reset();
  fake.onRpc("get_player_visible_locations", () => revealed);
  useCampaignStore().activeCampaignId = "c1";
});

describe("playerAtlasSource", () => {
  // Bug: the campaign names an unrevealed place, and its id becomes a flag, a chip or a count.
  it("passes on where the party is only when that place is revealed", async () => {
    standAt("hidden-lair");
    const hidden = run(() => playerAtlasSource.usePartyPlaceId());
    await flushPromises();
    expect(hidden.value).toBeNull();

    standAt("town");
    const shown = run(() => playerAtlasSource.usePartyPlaceId());
    await flushPromises();
    expect(shown.value).toBe("town");
  });

  // Bug: a player's place read going to the DM's base table, or an unrevealed `?at=` loading forever.
  it("reads one place from the revealed list only, and says when it is not there", async () => {
    const { found, missing } = run(() => ({
      found: playerAtlasSource.usePlace(() => "town"),
      missing: playerAtlasSource.usePlace(() => "hidden-lair"),
    }));
    await flushPromises();
    expect(found.data.value?.name).toBe("Town");
    expect(found.isError.value).toBe(false);
    expect(missing.data.value).toBeNull();
    expect(missing.isError.value).toBe(true);
    expect(fake.calls.filter((c) => c.kind === "table")).toEqual([]);
  });
});
