// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import SiteRunWaysOut from "./SiteRunWaysOut.vue";

vi.mock("@/composables/campaign/useCampaigns", () => ({ useSetCampaignLocation: () => ({ mutate: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/locations/useLocationState", () => ({ useAssertDoorState: () => ({ mutate: vi.fn() }) }));

const back = {
  id: "back", from_location_id: "hall", to_location_id: null, leads_out: true, door_kind: "door", label: "Back door",
  is_secret: false, starts_locked: false, from_location: { id: "hall", name: "Hall", parent: { id: "s1", name: "The Barrow" } }, to_location: null,
};

describe("SiteRunWaysOut", () => {
  // Bug (#1468): the screen with the tokens cannot tell which door a Move used.
  it("says which way out a Move used", async () => {
    setActivePinia(createPinia());
    useCampaignStore().activeCampaignId = "c1";
    const w = mount(SiteRunWaysOut, {
      props: { siteId: "s1", roomId: "hall", roomName: "Hall", doors: [back] as never, doorState: () => undefined },
      global: { stubs: { RouterLink: true } },
    });
    await w.findAll("button").find((b) => b.text() === "Move")!.trigger("click");
    expect(w.emitted("moved")).toEqual([["back"]]);
  });
});
