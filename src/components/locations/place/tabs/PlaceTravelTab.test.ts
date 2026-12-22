// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));

import { useCampaignStore } from "@/stores/campaign";
import type { Location } from "@/types/location.types";
import PlaceTravelTab from "./PlaceTravelTab.vue";
import { openCampaign, placeRow, tabPlugins } from "./tabTestKit";

const STUBS = ["SiteWaysOutPanel", "LocationJourney", "LocationRoadsPanel"];

async function mountFor(location: Location) {
  const wrapper = mount(PlaceTravelTab, {
    props: { location },
    global: { plugins: tabPlugins(), stubs: Object.fromEntries(STUBS.map((n) => [n, true])) },
  });
  await flushPromises();
  return wrapper;
}
const has = (wrapper: Awaited<ReturnType<typeof mountFor>>, name: string) => wrapper.findComponent({ name }).exists();

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = openCampaign();
});

describe("PlaceTravelTab", () => {
  // Bug: a room offered roads, or a town offered doors.
  it("gives a room its ways out and no roads, and a town the reverse", async () => {
    const room = await mountFor(placeRow("cell", "room", { parent_id: "keep", related_location_ids: ["town"] }));
    expect([has(room, "SiteWaysOutPanel"), has(room, "LocationRoadsPanel")]).toEqual([true, false]);
    // The room's ways are read through its site's panel, scoped to the room.
    expect(room.findComponent({ name: "SiteWaysOutPanel" }).props("roomId")).toBe("cell");
    expect(room.find('[data-drawer="related"]').exists()).toBe(false);
    const town = await mountFor(placeRow("town", "town"));
    expect([has(town, "SiteWaysOutPanel"), has(town, "LocationRoadsPanel")]).toEqual([false, true]);
  });

  // Bug: a place of another campaign shown the open campaign's roads and party, and a road added there
  // written into the open campaign from a place of the other.
  it("shows roads only for a place of the campaign that is open", async () => {
    const elsewhere = await mountFor(placeRow("ravenhold", "town", { campaign_id: "c2" }));
    expect([has(elsewhere, "LocationRoadsPanel"), has(elsewhere, "LocationJourney")]).toEqual([false, false]);
  });

  // Bug: a half-written road kept when the DM opens the next place, then added from that place instead.
  it("starts the road panel afresh for each place opened", async () => {
    const wrapper = await mountFor(placeRow("harbour", "town"));
    const first = wrapper.findComponent({ name: "LocationRoadsPanel" }).vm;
    await wrapper.setProps({ location: placeRow("brightwater", "town") });
    await flushPromises();
    expect(wrapper.findComponent({ name: "LocationRoadsPanel" }).vm).not.toBe(first);
  });

  // Bug: the related places dropped with the old section, or a link that leads nowhere.
  it("links the related places", async () => {
    fake.seed("locations", [placeRow("town", "town"), placeRow("mill", "building")]);
    const wrapper = await mountFor(placeRow("town", "town", { related_location_ids: ["mill"] }));
    await wrapper.get('[data-drawer="related"] button').trigger("click");
    expect(wrapper.get('a[href="/locations?at=mill"]').text()).toContain("mill");
  });

  // Bug: on the phone the ways-out form came before the journey, which sat below the fold (frame 29 leads with it).
  // CSS order is the mechanism, so the classes are the only thing a DOM without layout can show.
  it("puts the journey before the ways out below lg and the ways out first from lg up", async () => {
    const wrapper = await mountFor(placeRow("hall", "building", { related_location_ids: [] }));
    const order = (key: string) => wrapper.get(`[data-travel="${key}"]`).classes().filter((c) => c.includes("order-"));
    expect(order("journey")).toEqual(["order-1", "lg:order-2"]);
    expect(order("ways-out")).toEqual(["order-2", "lg:order-1"]);
  });
});
