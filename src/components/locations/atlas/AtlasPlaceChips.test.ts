// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import type { Location } from "@/types/location.types";

vi.mock("@/composables/locations/useSiteStructure", () => ({ useSiteStructure: () => ({ readiness: ref({}) }) }));

import AtlasPlaceChips from "./AtlasPlaceChips.vue";

const place = (location_type: string, extra: Partial<Location> = {}) => ({ id: "p", name: "p", location_type, tags: [], ...extra }) as Location;
const stubs = { SiteReadinessMeter: { template: "<i data-testid='meter' />" } };
const mountChips = (location: Location, todayYear = 1000, showType = true) =>
  mount(AtlasPlaceChips, { props: { location, todayYear, showType }, global: { stubs } });

describe("AtlasPlaceChips", () => {
  it("names the era only when the place is out of it", () => {
    expect(mountChips(place("town", { era_start: 900, era_end: 1100 })).text()).not.toContain("900");
    expect(mountChips(place("town", { era_start: 100, era_end: 200 })).text()).toContain("100–200");
  });

  it("draws the readiness chips for a site only", () => {
    expect(mountChips(place("dungeon")).find("[data-testid=meter]").exists()).toBe(true);
    expect(mountChips(place("town")).find("[data-testid=meter]").exists()).toBe(false);
  });

  // Bug: the phone's Read tab repeating the type the subtitle already says.
  it("leaves the type chip out when the phone's subtitle says it", () => {
    expect(mountChips(place("town"), 1000, true).text()).toContain("Town");
    expect(mountChips(place("town"), 1000, false).text()).not.toContain("Town");
  });

  it("shows the tags that say something beyond the type", () => {
    const w = mountChips(place("town", { tags: ["river", "town"] }));
    expect(w.text()).toContain("river");
  });
});
