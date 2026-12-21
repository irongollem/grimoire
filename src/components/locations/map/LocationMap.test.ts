import { config, enableAutoUnmount, mount } from "@vue/test-utils";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LocationMap from "./LocationMap.vue";
import { buildMapStack } from "@/lib/locations/mapStack";
import type { MapPin } from "@/types/location.types";

// The AI chip reads provenance through TanStack Query; these tests mount without a query client.
config.global.stubs = { ...config.global.stubs, AiImageBadge: true };

vi.mock("@/composables/locations/useSiteDoors", () => ({ useSiteDoors: () => ({ data: ref([]) }) }));
vi.mock("@/composables/locations/useSitePrepared", () => ({
  useSitePrepared: () => ({ marks: ref([]), counts: ref({}) }),
}));
vi.mock("@/composables/locations/useLocationState", () => ({
  useLocationStateForRooms: () => ({ stateOf: () => undefined }),
}));

const stack = buildMapStack({
  map_url: "https://example.test/world.webp",
  grid_calibration: null,
  map_layer_url: null,
  map_layer_stand_url: null,
  map_layer_calibration: null,
  plan_size: null,
});

const PIN: MapPin = {
  child_location_id: "loc-a",
  child_name: "Waterdeep",
  child_type: "city",
  child_image_url: null,
  x: 0.25,
  y: 0.5,
  visible_to_players: true,
};

function mountMap(props: Record<string, unknown> = {}) {
  return mount(LocationMap, {
    props: {
      stack,
      pins: [PIN],
      children: [{ id: "loc-a", name: "Waterdeep", location_type: "city" }],
      ...props,
    },
    global: { stubs: { SiteMapLegend: true, MapRegionsLayer: true, MapPreparedLayer: true } },
  });
}

/** A clean tap: the frame hands `LocationMap` the pointerdown target and the release point. */
async function tap(target: Element, clientX: number, clientY: number) {
  await target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX, clientY }));
  await target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX, clientY }));
}

beforeEach(() => {
  setActivePinia(createPinia());
  // The frame converts client coordinates through its container's box; give
  // the DOM test one: 200 x 100 at the origin.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
  });
});

// Unmount every map after its test: a tap arms the frame's 300 ms click swallow, and a map left mounted let that timer
// fire after the test environment was torn down ("window is not defined", which failed a CI shard on 21 Nov 2026).
enableAutoUnmount(afterEach);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LocationMap taps", () => {
  // Bug: the frame's tap no longer reaching the pins, so a pin on the explore screen or a player's map does nothing.
  it("opens a pin that is tapped twice", async () => {
    const wrapper = mountMap();
    const pin = wrapper.find("[data-pin-id='loc-a']").element;
    await tap(pin, 60, 60);
    await tap(pin, 60, 60);
    expect(wrapper.emitted("pin-click")).toEqual([["loc-a"]]);
  });
});

describe("LocationMap on a site's floor plan", () => {
  const spaces = [{ id: "r1", name: "Nave", location_type: "room" as const }];

  it("draws the rooms to run, with the legend, and moves the party from them", () => {
    const wrapper = mountMap({ showRegions: true, spaces });
    const regions = wrapper.findComponent({ name: "MapRegionsLayer" });
    expect(regions.props("mode")).toBe("run");
    regions.vm.$emit("move-party", "r1");
    expect(wrapper.emitted("move-party")).toEqual([["r1"]]);
    expect(wrapper.findComponent({ name: "SiteMapLegend" }).exists()).toBe(true);
  });

  it("keeps all floor-plan chrome away until the place has a space or a region", () => {
    const wrapper = mountMap({ showRegions: true, spaces: [] });
    expect(wrapper.findComponent({ name: "MapRegionsLayer" }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: "SiteMapLegend" }).exists()).toBe(false);
  });

  it("shows no floor-plan chrome on a place that does not carry one", () => {
    const wrapper = mountMap({ showRegions: false, spaces });
    expect(wrapper.findComponent({ name: "SiteMapLegend" }).exists()).toBe(false);
  });
});
