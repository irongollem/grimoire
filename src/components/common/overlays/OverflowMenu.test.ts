import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import OverflowMenu from "./OverflowMenu.vue";

const items = [
  { key: "clone", label: "Make a copy" },
  { key: "delete", label: "Delete", danger: true },
] as const;

describe("OverflowMenu", () => {
  it("opens on tap and emits the chosen key, then closes", async () => {
    const wrapper = mount(OverflowMenu, {
      props: { label: "More actions for Chicory", items },
      attachTo: document.body,
    });
    expect(document.body.textContent).not.toContain("Make a copy");
    await wrapper.get("button[aria-label='More actions for Chicory']").trigger("click");
    const entry = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Delete"));
    expect(entry).toBeTruthy();
    entry?.click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted("select")).toEqual([["delete"]]);
    expect(document.body.textContent).not.toContain("Make a copy");
    wrapper.unmount();
  });

  it("does not emit for an entry that is disabled", async () => {
    const wrapper = mount(OverflowMenu, {
      props: { label: "More", items: [{ key: "clone", label: "Make a copy", disabled: true, reason: "Read-only" }] },
      attachTo: document.body,
    });
    await wrapper.get("button[aria-label='More']").trigger("click");
    const entry = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Make a copy"))!;
    expect(entry.hasAttribute("disabled")).toBe(true);
    entry.click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted("select")).toBeUndefined();
    wrapper.unmount();
  });

  it("a disabled menu cannot be opened, and the trigger toggles it closed again", async () => {
    const locked = mount(OverflowMenu, { props: { label: "More", items, disabled: true }, attachTo: document.body });
    await locked.get("button[aria-label='More']").trigger("click");
    expect(document.body.textContent).not.toContain("Make a copy");
    locked.unmount();

    const wrapper = mount(OverflowMenu, { props: { label: "More", items }, attachTo: document.body });
    const trigger = wrapper.get("button[aria-label='More']");
    await trigger.trigger("click");
    expect(trigger.attributes("aria-expanded")).toBe("true");
    await trigger.trigger("click");
    expect(document.body.textContent).not.toContain("Make a copy");
    wrapper.unmount();
  });

  // #1437: the runner's "Autopilot for monsters" is on or off, and the menu is where it is read.
  it("marks an entry that is on, says the state of one that is off, and leaves plain actions unpressed", async () => {
    const wrapper = mount(OverflowMenu, {
      props: {
        label: "More",
        items: [
          { key: "on", label: "Autopilot", checked: true },
          { key: "off", label: "Fog", checked: false },
          { key: "act", label: "Make a copy" },
        ],
      },
      attachTo: document.body,
    });
    await wrapper.get("button[aria-label='More']").trigger("click");
    const entry = (label: string) => document.body.querySelector(`[role=dialog] button[aria-label='${label}']`)!;
    expect(entry("Autopilot").getAttribute("aria-pressed")).toBe("true");
    expect(entry("Autopilot").querySelector("svg")).not.toBeNull();
    expect(entry("Fog").getAttribute("aria-pressed")).toBe("false");
    expect(entry("Fog").querySelector("svg")).toBeNull();
    expect(entry("Make a copy").hasAttribute("aria-pressed")).toBe(false);
    wrapper.unmount();
  });

  // A header's "More" must read as a word, and still open the same menu.
  it("shows the trigger's word when given one", async () => {
    const wrapper = mount(OverflowMenu, {
      props: { label: "More combat actions", text: "More", items },
      attachTo: document.body,
    });
    const trigger = wrapper.get("button[aria-label='More combat actions']");
    expect(trigger.text()).toBe("More");
    await trigger.trigger("click");
    expect(document.body.textContent).toContain("Make a copy");
    wrapper.unmount();
  });
});

// Bug: three View toggles cost three reopenings of the menu, because a ticked entry closed it like an action does.
describe("OverflowMenu switches", () => {
  it("stays open after a ticked entry is flipped, and closes after a plain action", async () => {
    const wrapper = mount(OverflowMenu, {
      props: { label: "More", items: [{ key: "grid", label: "View: Grid", checked: true }, { key: "go", label: "Go" }] },
      attachTo: document.body,
    });
    await wrapper.get("button[aria-label='More']").trigger("click");
    const press = (text: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!.click();
    press("View: Grid");
    await wrapper.vm.$nextTick();
    expect(document.body.textContent).toContain("View: Grid");
    press("Go");
    await wrapper.vm.$nextTick();
    expect(document.body.textContent).not.toContain("View: Grid");
    expect(wrapper.emitted("select")).toEqual([["grid"], ["go"]]);
    wrapper.unmount();
  });
});
