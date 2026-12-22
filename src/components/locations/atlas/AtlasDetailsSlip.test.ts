// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import AtlasDetailsSlip from "./AtlasDetailsSlip.vue";
import { buildAtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

vi.mock("@/composables/ai/useHideAiArt", () => ({ useHideAiArt: () => ({ shownArt: () => null }) }));

const town = { id: "town", parent_id: null, name: "Redbrook", location_type: "town", image_url: null } as Location;

beforeEach(() => setActivePinia(createPinia()));

describe("AtlasDetailsSlip", () => {
  // Bug (frame 11): the folded chip saying nothing about the placing that folded it.
  it("says placing while Place all is up", () => {
    const text = () => shallowMount(AtlasDetailsSlip, { props: { location: town, index: buildAtlasIndex([town]) } }).text();
    expect(text()).not.toContain("placing");
    useLocationsUiStore().atlasPlacing = true;
    expect(text()).toContain("Town · placing");
  });
});
