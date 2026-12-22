// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { useLocationsUiStore } from "@/stores/ui/locations";
import MapPartyMarker from "./MapPartyMarker.vue";

const make = (scale = 1) => mount(MapPartyMarker, { props: { pin: { x: 0.25, y: 0.5 }, scale, name: "Market Hall" } });

describe("MapPartyMarker", () => {
  beforeEach(() => setActivePinia(createPinia()));
  // Bug (r2 walk, Saltmere 1440): picking the party's own pin raised its "Go there" card onto the flag, and the label covered the place's name.
  it("hangs below its pin while that pin is the picked one, so the pin's card above it stays readable", () => {
    const at = () => mount(MapPartyMarker, { props: { pin: { x: 0.5, y: 0.5, child_location_id: "p1" }, scale: 1, name: "Hall" } });
    expect(at().find("button").attributes("style")).toContain("translate(-0.25rem, -100%)");
    useLocationsUiStore().atlasPinSelectedId = "other";
    expect(at().find("button").attributes("style")).toContain("translate(-0.25rem, -100%)");
    useLocationsUiStore().atlasPinSelectedId = "p1";
    expect(at().find("button").attributes("style")).toContain("translate(-0.25rem, 0)");
  });
  it("emits select on a click, and lets that click go no further (the map would take it as a tap on nothing)", async () => {
    const wrapper = mount(MapPartyMarker, { props: { pin: { x: 0.25, y: 0.5 }, scale: 1, name: "Market Hall" }, attachTo: document.body });
    const outer = { clicked: false };
    document.body.addEventListener("click", () => (outer.clicked = true), { once: true });
    await wrapper.find("button").trigger("click");
    expect(wrapper.emitted("select")).toHaveLength(1);
    expect(outer.clicked).toBe(false);
  });
  it("stands at the pin's fractions and counter-scales to the frame's zoom", () => {
    const style = make(2).find("button").attributes("style") ?? "";
    expect(style).toContain("left: 25%");
    expect(style).toContain("top: 50%");
    expect(style).toContain("scale(0.5)");
  });
  // Bug (r1 final-phone-saltmere): a pin under the top row left the flag and its label cut off above it.
  it("hangs the flag and its label below a pin with no headroom, and stands above otherwise", () => {
    const keep = { x: 0, y: 100, width: 400, height: 400 };
    const at = (y: number) => mount(MapPartyMarker, { props: { pin: { x: 0.5, y: 0.5 }, scale: 1, name: "Hall", toFrame: () => ({ x: 200, y }), keep } });
    const low = at(120);
    expect(low.find("button").attributes("style")).toContain("translate(-0.25rem, 0)");
    expect(low.find("[data-testid=party-label]").classes()).toContain("top-full");
    const high = at(300);
    expect(high.find("button").attributes("style")).toContain("translate(-0.25rem, -100%)");
    expect(high.find("[data-testid=party-label]").classes()).toContain("bottom-full");
  });
});
