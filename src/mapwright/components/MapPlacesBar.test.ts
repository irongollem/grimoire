import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";

const inn = { id: "inn", name: "The Gull", location_type: "inn" as const, image_url: null };

describe("MapPlacesBar", () => {
  it("lets go of the chosen place on a second press, so a tap can make a new one", async () => {
    const pins = usePlacePins({
      recipePins: () => [],
      rowPins: () => [],
      places: () => [inn],
      storedView: () => null,
      view: () => null,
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
});
