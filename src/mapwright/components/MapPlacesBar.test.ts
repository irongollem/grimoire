import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { LAND_PIN_CHOICES } from "@/mapwright/lib/place/landPins";
import type { Pin } from "@/mapwright/public/types";

const inn = { id: "inn", name: "The Gull", location_type: "inn" as const, image_url: null };

describe("MapPlacesBar", () => {
  it("lets go of the chosen place on a second press, so a tap can make a new one", async () => {
    const pins = usePlacePins({
      recipePins: () => [],
      rowPins: () => [],
      places: () => [inn],
      storedView: () => null,
      view: () => null,
      maxCoord: 20_000,
      commit: () => {},
      newId: () => "n",
    });
    const wrapper = mount(MapPlacesBar, { props: { pins, places: [inn] } });
    const chip = wrapper.findAll("button").find((button) => button.text() === "The Gull")!;
    await chip.trigger("click");
    expect(pins.chosen.value).toBe("inn");
    await chip.trigger("click");
    expect(pins.chosen.value).toBeNull();
    wrapper.unmount();
  });

  it("marks a place on the map as one of the given kinds, and offers none without them", async () => {
    let held: Pin<string>[] = [{ id: "n", kind: "place", x: 0, y: 0, locationId: "inn" }];
    const pins = usePlacePins({
      recipePins: () => held,
      rowPins: () => [],
      places: () => [inn],
      storedView: () => null,
      view: () => ({ cx: 0, cy: 0, width: 1000 }),
      commit: (next) => {
        held = next;
      },
      newId: () => "n",
      maxCoord: 400_000,
    });
    pins.chosen.value = "inn";
    const town = mount(MapPlacesBar, { props: { pins, places: [inn] } });
    expect(town.text()).not.toContain("Marked as");
    town.unmount();
    const land = mount(MapPlacesBar, { props: { pins, places: [inn], kinds: LAND_PIN_CHOICES } });
    expect(land.text()).toContain("Marked as");
    await land.findAll("button").find((button) => button.text() === "Capital")!.trigger("click");
    expect(held[0].kind).toBe("capital");
    pins.chosen.value = null;
    await land.vm.$nextTick();
    expect(land.text()).not.toContain("Marked as");
    land.unmount();
  });

  it.each([
    [[inn], "tap a building"],
    [[], "Tap a building"],
  ])("never tells a land's DM to tap a building (bug: advice for something a land has not got)", (places, advice) => {
    const pins = usePlacePins({
      recipePins: () => [],
      rowPins: () => [],
      places: () => places,
      storedView: () => null,
      view: () => null,
      maxCoord: 400_000,
      commit: () => {},
      newId: () => "n",
    });
    const town = mount(MapPlacesBar, { props: { pins, places } });
    expect(town.text()).toContain(advice);
    town.unmount();
    const land = mount(MapPlacesBar, { props: { pins, places, tapMakes: false } });
    expect(land.text()).not.toContain(advice);
    land.unmount();
  });
});
