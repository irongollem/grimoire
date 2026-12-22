// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { vi } from "vitest";
import type { Location } from "@/types/location.types";

const ui = vi.hoisted(() => ({ store: { placeTab: "read" } as { placeTab: string } }));
vi.mock("@/stores/ui/locations", async () => {
  const { reactive } = await import("vue");
  const store = reactive(ui.store);
  return { useLocationsUiStore: () => store };
});
vi.mock("@/composables/locations/usePlaceSections", async () => {
  const { ref } = await import("vue");
  return { usePlaceSections: () => ({ tabCounts: ref({ here: 34, travel: 5, lore: 25 }) }) };
});

import AtlasPlaceTabs from "./AtlasPlaceTabs.vue";

const location = { id: "p", name: "p", location_type: "town", tags: [] } as unknown as Location;
const mountTabs = (compact: boolean) => shallowMount(AtlasPlaceTabs, { props: { location, todayYear: 1000, compact }, global: { stubs: { AtlasTabStrip: false } } });

describe("AtlasPlaceTabs", () => {
  beforeEach(() => {
    ui.store.placeTab = "read";
  });

  // Bug: era, tags and readiness folded out of the phone head and nowhere else, so a phone could not see them.
  it("opens the phone's Read tab with the chips the head has no room for, without the type", () => {
    const chips = mountTabs(true).findComponent({ name: "AtlasPlaceChips" });
    expect(chips.exists()).toBe(true);
    expect(chips.props("showType")).toBe(false);
  });

  // Bug: the desk showing the chips twice, once in the head and once above Read.
  it("leaves them to the head on the desk", () => {
    expect(mountTabs(false).findComponent({ name: "AtlasPlaceChips" }).exists()).toBe(false);
  });

  it("shows the chips on Read only", () => {
    ui.store.placeTab = "here";
    expect(mountTabs(true).findComponent({ name: "AtlasPlaceChips" }).exists()).toBe(false);
  });

  it("gives the phone's tabs a touch-sized row", () => {
    expect(mountTabs(true).findComponent({ name: "TabBar" }).props("wrapperClass")).toContain("min-h-11");
    expect(mountTabs(false).findComponent({ name: "TabBar" }).props("wrapperClass")).not.toContain("min-h-11");
  });
});
