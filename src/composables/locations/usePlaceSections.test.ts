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
import { openCampaign, placeRow, tabPlugins } from "@/components/locations/place/tabs/tabTestKit";
import type { Location } from "@/types/location.types";
import { usePlaceSections } from "./usePlaceSections";

async function sectionsOf(location: Location) {
  let result!: ReturnType<typeof usePlaceSections>;
  mount({ setup: () => { result = usePlaceSections(location); return () => null; } }, { global: { plugins: tabPlugins() } });
  await flushPromises();
  await flushPromises();
  return result;
}

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = openCampaign();
});

describe("usePlaceSections", () => {
  // Bug: a site's Here tab counting its nested sites (floors) with its rooms, and rooms listed twice under "Inside".
  it("counts a site's rooms, and keeps them out of Inside", async () => {
    const keep = placeRow("keep", "dungeon");
    fake.seed("locations", [keep, placeRow("cell", "room", { parent_id: "keep" }), placeRow("hall", "room", { parent_id: "keep" }), placeRow("undercroft", "dungeon", { parent_id: "keep" })]);
    const { tabCounts, hereSections, inside } = await sectionsOf(keep);
    expect(tabCounts.value.here).toBe(2);
    expect(inside.value.map((c) => c.id)).toEqual(["undercroft"]);
    expect(hereSections.value.find((s) => s.id === "rooms")?.count).toBe(2);
  });

  // Bug (design 13): a notice board counted under Prepared here and again under Notice boards.
  it("counts a notice board once, under Notice boards", async () => {
    const town = placeRow("town", "town");
    fake.seed("locations", [town]);
    fake.seed("location_placements", [
      { id: "p1", location_id: "town", trap_id: "t1", notice_board_id: null },
      { id: "p2", location_id: "town", trap_id: null, notice_board_id: "b1" },
    ]);
    const { hereSections } = await sectionsOf(town);
    const count = (id: string) => hereSections.value.find((s) => s.id === id)?.count;
    expect([count("prepared"), count("noticeBoards")]).toEqual([1, 1]);
  });

  // Bug: a drawer offered to a kind of place that never had the section.
  it("has Store for a store type only", async () => {
    fake.seed("locations", [placeRow("town", "town"), placeRow("inn", "inn")]);
    const ids = async (location: Location) => (await sectionsOf(location)).hereSections.value.map((s) => s.id);
    expect(await ids(placeRow("town", "town"))).not.toContain("store");
    expect(await ids(placeRow("inn", "inn"))).toContain("store");
  });
});
