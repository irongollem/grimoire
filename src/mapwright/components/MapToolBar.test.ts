import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";
import type { MapTool } from "@/mapwright/lib/place/mapTool";

describe("MapToolBar", () => {
  const bar = (modelValue: MapTool | null) => {
    const wrapper = mount(MapToolBar, {
      props: { modelValue, "onUpdate:modelValue": (next) => wrapper.setProps({ modelValue: next }) },
    });
    const button = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!;
    return { wrapper, button };
  };

  it("sticks only the tool buttons, never the tool's own controls", () => {
    // Bug: a long list of places stuck to the top, taller than a phone's panel and covering the sliders.
    const wrapper = mount(MapToolBar, { props: { modelValue: "places" }, slots: { default: '<ul data-testid="list" />' } });
    const stuck = wrapper.findAll(".sticky");
    expect(stuck).toHaveLength(1);
    expect(stuck[0].findAll("button")).toHaveLength(5);
    expect(stuck[0].find('[data-testid="list"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="list"]').exists()).toBe(true);
  });

  it("offers only the tools a maker has", () => {
    // Bug: Lock, Draw or Cut on a land, where there is nothing behind the button.
    const wrapper = mount(MapToolBar, { props: { modelValue: null, tools: ["paint", "places"] } });
    expect(wrapper.findAll("button").map((b) => b.text())).toEqual(["Paint", "Places"]);
  });

  it("takes one tool at a time and puts it away on a second press", async () => {
    // Bug: two tools taking the same pointer, or a tool that cannot be put down.
    const { wrapper, button } = bar(null);
    await button("Lock").trigger("click");
    expect(wrapper.props("modelValue")).toBe("lock");
    await button("Places").trigger("click");
    expect(wrapper.props("modelValue")).toBe("places");
    expect(button("Lock").attributes("aria-pressed")).toBe("false");
    await button("Places").trigger("click");
    expect(wrapper.props("modelValue")).toBeNull();
  });
});
