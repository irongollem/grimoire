// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import SoundEffectPicker from "@/components/soundboard/SoundEffectPicker.vue";

describe("SoundEffectPicker", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  async function openPicker() {
    const wrapper = mount(SoundEffectPicker, { attachTo: document.body, props: { modelValue: "none" } });
    await wrapper.find("button").trigger("click");
    return wrapper;
  }

  function popupButtons(): HTMLButtonElement[] {
    return [...document.body.querySelectorAll<HTMLButtonElement>("[data-slip] button")];
  }

  it("offers Kettle, after Sewer, and choosing it emits 'kettle'", async () => {
    const wrapper = await openPicker();

    const labels = popupButtons().map((b) => b.textContent?.trim());
    expect(labels.slice(-2)).toEqual(["Sewer", "Kettle"]);

    popupButtons().find((b) => b.textContent?.trim() === "Kettle")?.click();
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted("update:modelValue")).toEqual([["kettle"]]);
  });

  it("is a panel its mixer knows to be its own, and closes on a press elsewhere", async () => {
    await openPicker();
    expect(document.body.querySelector("[data-slip]")?.hasAttribute("data-nested-popover")).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(popupButtons()).toHaveLength(0);
  });

  it("names the chosen effect on the trigger, so a kettle does not read as 'Off'", async () => {
    const wrapper = mount(SoundEffectPicker, { attachTo: document.body, props: { modelValue: "kettle", target: "Master" } });

    expect(wrapper.find("button").attributes("aria-label") ?? wrapper.html()).toContain("Effect on Master: Kettle");
  });
});
