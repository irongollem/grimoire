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
import PlaceHereTab from "./PlaceHereTab.vue";
import { openCampaign, placeRow, tabPlugins } from "./tabTestKit";

const STUBS = ["SiteRoomsPanel", "StoreInventory", "LocationLootPanel", "LocationSortPanel", "LocationPlacementAdd"];

async function mountFor(location: Location) {
  const wrapper = mount(PlaceHereTab, {
    props: { location },
    global: { plugins: tabPlugins(), stubs: Object.fromEntries(STUBS.map((n) => [n, true])) },
  });
  await flushPromises();
  await flushPromises();
  return wrapper;
}
const openDrawer = async (wrapper: Awaited<ReturnType<typeof mountFor>>, id: string) => {
  const header = wrapper.get(`[data-drawer="${id}"] button`);
  if (header.attributes("aria-expanded") !== "true") await header.trigger("click");
  await flushPromises();
};

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = openCampaign("harbour");
});

describe("PlaceHereTab", () => {
  // Bug: a tab that opens every drawer at once, or none, or a child row that goes nowhere.
  it("opens the first drawer, one at a time, and a child row selects that place", async () => {
    fake.seed("locations", [placeRow("harbour", "city"), placeRow("quay", "district", { parent_id: "harbour" })]);
    fake.seed("encounters", [{ id: "e1", name: "Dock brawl", location_id: "harbour", campaign_id: "c1", user_id: "dm", is_finished: true }]);
    const wrapper = await mountFor(placeRow("harbour", "city"));
    expect(wrapper.text()).toContain("quay");
    expect(wrapper.text()).not.toContain("Dock brawl");
    await wrapper.findAll("button").find((b) => b.text().includes("quay"))!.trigger("click");
    expect(wrapper.emitted("select")).toEqual([["quay"]]);
    await openDrawer(wrapper, "encounters");
    expect(wrapper.text()).toContain("Dock brawl");
    expect(wrapper.text()).toContain("Done");
    expect(wrapper.text()).not.toContain("quay");
  });

  // Bug: boards listed in "Prepared here" as well as under "Notice boards", or their remove control lost.
  it("lists a notice board under Notice boards and not under Prepared here", async () => {
    fake.seed("locations", [placeRow("harbour", "city")]);
    fake.seed("location_placements", [
      { id: "p1", location_id: "harbour", trap_id: "t1", trap: { id: "t1", name: "Loose plank" }, notice_board_id: null },
      { id: "p2", location_id: "harbour", trap_id: null, notice_board_id: "b1", notice_board: { id: "b1", name: "The Gilded Wall" } },
    ]);
    const wrapper = await mountFor(placeRow("harbour", "city"));
    await openDrawer(wrapper, "prepared");
    expect(wrapper.text()).toContain("Loose plank");
    expect(wrapper.text()).not.toContain("The Gilded Wall");
    await openDrawer(wrapper, "noticeBoards");
    expect(wrapper.text()).toContain("The Gilded Wall");
    expect(wrapper.text()).not.toContain("Loose plank");
    expect(wrapper.html()).toContain("Remove from this location");
    expect(wrapper.findComponent({ name: "LocationPlacementAdd" }).exists()).toBe(false);
  });

  // Bug: an empty section with no way left to add to it, because it is neither a drawer nor on the Empty line.
  it("folds an empty section into the Empty line, which opens it", async () => {
    fake.seed("locations", [placeRow("inn", "inn")]);
    const wrapper = await mountFor(placeRow("inn", "inn"));
    expect(wrapper.find('[data-drawer="store"]').exists()).toBe(false);
    await wrapper.findAll("button").find((b) => b.text() === "add wares")!.trigger("click");
    expect(wrapper.find('[data-drawer="store"]').exists()).toBe(true);
    expect(wrapper.findComponent({ name: "StoreInventory" }).exists()).toBe(true);
  });

  // Bug caught (#1284): the class beside a resident read the primary-class mirror, so a Fighter 4 / Wizard 3 showed "Fighter".
  it("names every class of a character who is here", async () => {
    fake.seed("locations", [placeRow("harbour", "city")]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1", user_id: "dm", name: "Wren", level: 7, current_location_id: "harbour" }]);
    // Read campaign-wide through a filter on the joined `party_members.campaign_id`; the fake matches a flat key.
    fake.seed("character_classes", [
      { id: "k1", party_member_id: "pm1", class_name: "Fighter", subclass_name: null, levels: 4, is_primary: true, sort_order: 0, "party_members.campaign_id": "c1" },
      { id: "k2", party_member_id: "pm1", class_name: "Wizard", subclass_name: null, levels: 3, is_primary: false, sort_order: 1, "party_members.campaign_id": "c1" },
    ]);
    const wrapper = await mountFor(placeRow("harbour", "city"));
    await openDrawer(wrapper, "currentlyHere");
    expect(wrapper.text()).toContain("Fighter 4 / Wizard 3");
  });
});
