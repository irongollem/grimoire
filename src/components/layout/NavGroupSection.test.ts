// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import NavGroupSection from "@/components/layout/NavGroupSection.vue";

const props = { id: "run", label: "Run", folded: false, count: 3 } as const;

describe("NavGroupSection", () => {
  // Bug caught: the header stays a fold button while editing, so a click does nothing or folds a group the editor shows open.
  it("is a plain label that does not fold while the sidebar is edited", async () => {
    const wrapper = mount(NavGroupSection, { props: { ...props, editing: true } });
    expect(wrapper.find("button").exists()).toBe(false);
    expect(wrapper.emitted("toggle")).toBeUndefined();
    await wrapper.setProps({ editing: false });
    await wrapper.find("button").trigger("click");
    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });
});
