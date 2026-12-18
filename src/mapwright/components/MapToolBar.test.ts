import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";

describe("MapToolBar", () => {
  const bar = (modelValue: "paint" | "lock" | "places" | null) => {
    const wrapper = mount(MapToolBar, {
      props: { modelValue, "onUpdate:modelValue": (next) => wrapper.setProps({ modelValue: next }) },
    });
    const button = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!;
    return { wrapper, button };
  };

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
