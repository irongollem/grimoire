// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapPartyMarker from "./MapPartyMarker.vue";

const make = (scale = 1) => mount(MapPartyMarker, { props: { pin: { x: 0.25, y: 0.5 }, scale, name: "Market Hall" } });

describe("MapPartyMarker", () => {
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
});
