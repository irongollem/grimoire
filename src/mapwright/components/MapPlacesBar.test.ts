import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { LAND_PIN_CHOICES } from "@/mapwright/lib/place/landPins";
import type { LandEdit } from "@/mapwright/public/land";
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

describe("MapPlacesBar and an invented place", () => {
  function chosenLand(choose: string | null) {
    let edits: LandEdit[] = [];
    const pins = usePlacePins({
      recipePins: () => [],
      rowPins: () => [],
      places: () => [],
      storedView: () => null,
      view: () => ({ cx: 0, cy: 0, width: 1000 }),
      commit: () => {},
      newId: () => "n",
      maxCoord: 20_000,
      marks: () => [{ id: "s-1-1", kind: "settlement", at: [0, 0], name: "Harrow", tier: 1 }],
      edits: () => edits,
      commitEdits: (next) => {
        edits = next;
      },
    });
    pins.chosen.value = choose;
    return { pins, edits: () => edits };
  }

  it("shows a name box and its caption for an invented place only, and no kind picker", () => {
    // Bug: the name box shown for a child place (renaming what the Atlas owns) or never shown for the land's own.
    const some = chosenLand("s-1-1");
    const bar = mount(MapPlacesBar, { props: { pins: some.pins, places: [], kinds: LAND_PIN_CHOICES } });
    expect((bar.find("input").element as HTMLInputElement).value).toBe("Harrow");
    expect(bar.text()).toContain("A place the land grew. Drag it, rename it or take it off.");
    expect(bar.text()).not.toContain("Marked as");
    bar.unmount();
    const none = mount(MapPlacesBar, { props: { pins: chosenLand(null).pins, places: [], kinds: LAND_PIN_CHOICES } });
    expect(none.find("input").exists()).toBe(false);
    none.unmount();
  });

  it("renames when the box is let go of, keeps the name when it is emptied, and Take off removes the place", async () => {
    // Bug: a rename on every key, an emptied box wiping the name, or Take off dead for an invented place.
    const { pins, edits } = chosenLand("s-1-1");
    const bar = mount(MapPlacesBar, { props: { pins, places: [] } });
    await bar.find("input").setValue("");
    await bar.find("input").trigger("change");
    expect(edits()).toEqual([]);
    await bar.find("input").setValue("Harrowgate");
    await bar.find("input").trigger("change");
    expect(edits()).toEqual([{ of: "s-1-1", name: "Harrowgate", tier: 1 }]);
    await bar.findAll("button").find((b) => b.text() === "Take off")!.trigger("click");
    expect(edits()).toEqual([{ of: "s-1-1", gone: true }]);
    bar.unmount();
  });
});
