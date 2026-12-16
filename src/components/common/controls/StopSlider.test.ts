// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import StopSlider from "./StopSlider.vue";

const stops = [
  { value: "none", label: "No AI" },
  { value: "search", label: "Smart search only" },
  { value: "everything", label: "Everything" },
];
const render = () => mount(StopSlider, { props: { modelValue: "search", stops, label: "AI in this campaign" } });

describe("StopSlider", () => {
  // Bug: the slider's position is off by one from the stop it reports, or a name under it does nothing.
  it("reports the stop the slider is moved to, and the one whose name is clicked", async () => {
    const wrapper = render();
    expect(wrapper.get("input").element.value).toBe("1");
    await wrapper.get("input").setValue(2);
    await wrapper.findAll("button").find((b) => b.text() === "No AI")!.trigger("click");
    expect(wrapper.emitted("update:modelValue")).toEqual([["everything"], ["none"]]);
  });
});
