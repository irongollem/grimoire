import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import DoorLightButton from "./DoorLightButton.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("DoorLightButton", () => {
  it("lights the way on a click and puts it out on the next (bug: a lit way that could not be cleared)", async () => {
    const ui = useLocationsUiStore();
    const w = mount(DoorLightButton, { props: { doorId: "d1", placed: true } });
    await w.find("button").trigger("click");
    expect(ui.atlasLitWayId).toBe("d1");
    await w.find("button").trigger("click");
    expect(ui.atlasLitWayId).toBeNull();
  });

  it("moves the light to another way when it is picked (bug: two ways lit)", async () => {
    const ui = useLocationsUiStore();
    ui.atlasLitWayId = "d1";
    const w = mount(DoorLightButton, { props: { doorId: "d2", placed: true } });
    await w.find("button").trigger("click");
    expect(ui.atlasLitWayId).toBe("d2");
  });

  it("offers nothing for a way with no edge on the plan (bug: lighting a bar that is not drawn)", () => {
    const w = mount(DoorLightButton, { props: { doorId: "d1", placed: false } });
    expect(w.find("button").exists()).toBe(false);
  });
});
