// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const given = vi.hoisted(() => ({ journey: null as { distance: { value: number; unit: string } | null; time: { days: number; hours: number } | null } | null }));
vi.mock("@/composables/locations/useLocationJourney", () => ({
  useLocationJourney: () => ({ distance: ref(given.journey?.distance ?? null), time: ref(given.journey?.time ?? null) }),
}));

// happy-dom lays nothing out, so the chip's measured size is given.
vi.mock("@vueuse/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vueuse/core")>();
  return { ...actual, useElementSize: () => ({ width: ref(110), height: ref(28), stop: () => {} }) };
});

import MapRouteLine from "./MapRouteLine.vue";

const make = (scale = 1) => mount(MapRouteLine, { props: { from: { x: 0.2, y: 0.4 }, to: { x: 0.6, y: 0.6 }, partyPlaceId: "a", destinationId: "b", scale } });

describe("MapRouteLine", () => {
  // Bug caught: a line drawn with an empty slip where no distance is known.
  it("draws nothing without a known distance", () => {
    given.journey = { distance: null, time: null };
    expect(make().find("[data-testid=map-route-line]").exists()).toBe(false);
  });
  it("puts the distance and the time on a slip at the line's middle, which opens Travel on click", async () => {
    given.journey = { distance: { value: 14, unit: "mi" }, time: { days: 0, hours: 5 } };
    const wrapper = make();
    const slip = wrapper.get("[data-testid=map-route-slip]");
    const chip = wrapper.get("[data-testid=map-route-chip]");
    expect(slip.attributes("data-slip")).toBeDefined();
    expect(chip.text()).toContain("14 mi");
    expect(chip.text()).toContain("5 hours");
    expect(slip.attributes("style")).toContain("left: 40%");
    expect(slip.attributes("style")).toContain("top: 50%");
    await chip.trigger("click");
    expect(wrapper.emitted("open")).toHaveLength(1);
  });
  // Bug caught: the slip growing with the zoom, or the line catching the map's pointer.
  it("keeps the slip's size at any zoom and leaves the map's pointer alone outside the slip", () => {
    given.journey = { distance: { value: 14, unit: "mi" }, time: { days: 0, hours: 5 } };
    const wrapper = make(2);
    expect(wrapper.get("[data-testid=map-route-slip]").attributes("style")).toContain("scale(0.5)");
    expect(wrapper.get("[data-testid=map-route-line]").classes()).toContain("pointer-events-none");
  });

  // Bug: the chip cut at the screen's edge on a phone, where the line's middle sits near the free rect's side.
  it("slides the chip back inside the free rect, and leaves one that fits alone", () => {
    given.journey = { distance: { value: 14, unit: "mi" }, time: { days: 0, hours: 5 } };
    const keep = { x: 12, y: 56, width: 366, height: 400 };
    const at = (x: number) => mount(MapRouteLine, {
      props: { from: { x: 0.2, y: 0.4 }, to: { x: 0.6, y: 0.6 }, partyPlaceId: "a", destinationId: "b", scale: 1, keep, toFrame: () => ({ x, y: 200 }) },
    }).get("[data-testid=map-route-slip]").attributes("style");
    expect(at(200)).toContain("translate(0px, 0px)");
    // 378 is the free rect's right edge, the chip is 110 wide: its middle may not pass 323.
    expect(at(370)).toContain("translate(-47px, 0px)");
    expect(at(20)).toContain("translate(47px, 0px)");
  });
});
