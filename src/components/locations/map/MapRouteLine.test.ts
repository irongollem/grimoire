// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const given = vi.hoisted(() => ({ journey: null as { distance: { value: number; unit: string } | null; time: { days: number; hours: number } | null } | null }));
vi.mock("@/composables/locations/useLocationJourney", () => ({
  useLocationJourney: () => ({ distance: ref(given.journey?.distance ?? null), time: ref(given.journey?.time ?? null) }),
}));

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
});
