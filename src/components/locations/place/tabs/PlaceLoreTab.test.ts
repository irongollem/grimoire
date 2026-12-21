// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));

// What ties a place has is assembled from many tables and tested with that read; here there are none.
vi.mock("@/lib/worldLinks/connectionsQuery", async (original) => ({
  ...(await original<typeof import("@/lib/worldLinks/connectionsQuery")>()),
  fetchConnections: async () => [],
}));

import { useCampaignStore } from "@/stores/campaign";
import PlaceLoreTab from "./PlaceLoreTab.vue";
import { openCampaign, placeRow, tabPlugins } from "./tabTestKit";

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = openCampaign();
  fake.onRpc("get_entity_backlinks", () => []);
  fake.onRpc("get_canon_here", () => ({ clues: [], passages: [], lore: [], knows: [], about: [] }));
});

describe("PlaceLoreTab", () => {
  // Bug: a place with no ties losing the way to add one, or "Mentioned in" vanishing instead of saying nothing does.
  it("offers a connection on the Empty line and still says where it is mentioned", async () => {
    const wrapper = mount(PlaceLoreTab, {
      props: { location: placeRow("harbour", "city") },
      global: { plugins: tabPlugins(), stubs: { ConnectionsSection: true, EntityBacklinks: true, PlaceHabitat: true, CanonHere: true } },
    });
    await flushPromises();
    await flushPromises();
    expect(wrapper.find('[data-drawer="clues"]').exists()).toBe(false);
    expect(wrapper.find('[data-drawer="mentioned"]').exists()).toBe(true);
    await wrapper.findAll("button").find((b) => b.text() === "add a connection")!.trigger("click");
    expect(wrapper.findComponent({ name: "ConnectionsSection" }).exists()).toBe(true);
  });
});
