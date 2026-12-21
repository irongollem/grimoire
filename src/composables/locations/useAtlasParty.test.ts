import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { ref } from "vue";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import type { MapPin } from "@/types/location.types";
import { useAtlasParty } from "./useAtlasParty";

const pin = (id: string, visible = true): MapPin => ({ child_location_id: id, child_name: id, child_type: "building", child_image_url: null, x: 0.2, y: 0.3, visible_to_players: visible });
const index = { byId: new Map([["hall", { id: "hall", parent_id: "town" }], ["cellar", { id: "cellar", parent_id: "hall" }]]) } as unknown as AtlasIndex;

beforeEach(() => {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaign = { id: "c1", current_location_id: "cellar" } as unknown as Campaign;
});

describe("useAtlasParty", () => {
  it("reads the party's place from the campaign and flags the pinned place above it", () => {
    const party = useAtlasParty({ pins: [pin("hall")], index, show: true });
    expect(party.partyPlaceId.value).toBe("cellar");
    expect(party.pin.value?.child_location_id).toBe("hall");
  });
  // Bug: a flag on the stand-in or on a site's plan, where the party has its own handling.
  it("draws no flag where the map is not one to flag", () => {
    const show = ref(false);
    expect(useAtlasParty({ pins: [pin("hall")], index, show }).pin.value).toBeNull();
  });
  // Bug: the player's screen showing the party on a place the player has not been shown.
  it("hands the pin to reveal, which can refuse it", () => {
    const party = useAtlasParty({ pins: [pin("hall", false)], index, show: true, reveal: (p) => p.visible_to_players });
    expect(party.pin.value).toBeNull();
  });
});
