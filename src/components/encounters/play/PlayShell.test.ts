// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount } from "@vue/test-utils";
import { defineComponent, h, markRaw, onBeforeUnmount, shallowRef, type Component } from "vue";
import { useAppUiStore } from "@/stores/ui/app";
import PlayShell from "./PlayShell.vue";

const slots = {
  bar: "<i data-testid='bar' />",
  left: "<i data-testid='left' />",
  map: "<i data-testid='centre' />",
  right: "<i data-testid='card' />",
  foot: "<i data-testid='foot' />",
};

function mountShell(props: Record<string, unknown> = {}) {
  return mount(PlayShell, { props: { leftLabel: "Left", rightLabel: "Right", ...props }, slots, global: { stubs: { ResizeHandle: true } }, attachTo: document.body });
}

describe("PlayShell", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    document.body.innerHTML = "";
  });

  // Bug caught: the new props changing the frame SiteExploreView still draws with none of them.
  it("with no props is the three columns: left, centre and a resizable card beside it", () => {
    const w = mountShell();
    expect(w.find("[aria-label=Left] [data-testid=left]").exists()).toBe(true);
    expect(w.find("[aria-label=Right] [data-testid=card]").exists()).toBe(true);
    expect(w.findComponent({ name: "ResizeHandle" }).exists()).toBe(true);
    expect(w.find("[data-slip]").exists()).toBe(false);
  });

  // Bug caught: a no-map fight keeping an empty 16rem column beside its roster.
  it("drops the left column when it is told to", () => {
    const w = mountShell({ showLeft: false });
    expect(w.find("[aria-label=Left]").exists()).toBe(false);
    expect(w.find("[data-testid=centre]").exists()).toBe(true);
  });

  it("draws no column and no handle while the card is closed", () => {
    const w = mountShell({ cardOpen: false });
    expect(w.find("[data-testid=card]").exists()).toBe(false);
    expect(w.findComponent({ name: "ResizeHandle" }).exists()).toBe(false);
  });

  // Bug caught: the slip taking a column, or lying over the map's right edge, so a 768 px tablet loses map again.
  it("a slip lies over the roster from the left, not over the map: no handle, no column, flagged data-slip, only while open", async () => {
    const w = mountShell({ cardMode: "slip" });
    const slip = w.get("[data-slip]");
    expect(slip.find("[data-testid=card]").exists()).toBe(true);
    expect(w.get("main").element.contains(slip.element)).toBe(false);
    expect(slip.classes()).toContain("left-0");
    expect(slip.classes()).not.toContain("right-0");
    expect(w.findComponent({ name: "ResizeHandle" }).exists()).toBe(false);
    await w.setProps({ cardOpen: false });
    expect(w.find("[data-slip]").exists()).toBe(false);
  });

  // Bug caught: the phone card drawn inside the frame, under the bar and the foot, instead of over the whole window.
  it("full puts the card in a sheet on the body, only while open", async () => {
    const w = mountShell({ cardMode: "full" });
    const sheet = document.body.querySelector("[data-testid=play-card-full]");
    expect(sheet).not.toBeNull();
    expect(sheet!.querySelector("[data-testid=card]")).not.toBeNull();
    expect(w.find("[data-testid=card]").exists()).toBe(false);
    await w.setProps({ cardOpen: false });
    expect(document.body.querySelector("[data-testid=play-card-full]")).toBeNull();
  });

  it("the foot slot sits under the columns", () => {
    const w = mountShell();
    expect(w.find("[data-testid=foot]").exists()).toBe(true);
  });

  // Bug caught: the app's bars left over a fight in one card mode, or the runner losing the sidebar's rail (#1437).
  it("drops the app's bars and keeps the rail in every mode, and gives both back", () => {
    const ui = useAppUiStore();
    for (const cardMode of ["column", "slip", "full"] as const) {
      const w = mountShell({ cardMode });
      expect([ui.editorFocus, ui.focusSidebar]).toEqual([true, "rail"]);
      w.unmount();
      expect([ui.editorFocus, ui.focusSidebar]).toEqual([false, "none"]);
    }
  });

  // Bug caught: the runner's rail carried onto a chromeless editor opened from it, which only ever sets editorFocus.
  it("leaves no sidebar behind for a chromeless screen that replaces it", async () => {
    const ui = useAppUiStore();
    // As the Cartographer editors and the Book Nook studio do it: in setup, not on mount.
    const Chromeless = defineComponent({
      setup() {
        ui.editorFocus = true;
        onBeforeUnmount(() => { ui.editorFocus = false; });
        return () => h("div");
      },
    });
    const screen = shallowRef<Component>(markRaw(PlayShell));
    const w = mount(
      defineComponent({ setup: () => () => h(screen.value, { leftLabel: "Left", rightLabel: "Right" }) }),
      { global: { stubs: { ResizeHandle: true } } },
    );
    expect(ui.focusSidebar).toBe("rail");
    screen.value = markRaw(Chromeless);
    await w.vm.$nextTick();
    expect([ui.editorFocus, ui.focusSidebar]).toEqual([true, "none"]);
    w.unmount();
  });
});
