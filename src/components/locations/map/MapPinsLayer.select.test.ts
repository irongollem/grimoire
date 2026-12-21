import { describe, it, expect, afterEach, vi } from "vitest";
import { config, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import MapPinsLayer from "./MapPinsLayer.vue";
import type { MapPin } from "@/types/location.types";

config.global.stubs = { ...config.global.stubs, AiImageBadge: true };

const pin = (id: string, name: string): MapPin => ({
  child_location_id: id,
  child_name: name,
  child_type: "building",
  child_image_url: null,
  x: 0.4,
  y: 0.6,
  visible_to_players: true,
});

function mountLayer(props: Record<string, unknown> = {}) {
  setActivePinia(createPinia());
  const wrapper = mount(MapPinsLayer, {
    props: {
      pins: [pin("hall", "Market Hall"), pin("mill", "Raven Mill")],
      children: [],
      mapKey: "map",
      mode: "view",
      interaction: "select",
      scale: 1,
      toImageFraction: () => null,
      ...props,
    },
    attachTo: document.body,
  });
  const vm = wrapper.vm as unknown as { handleTap: (t: EventTarget | null) => boolean };
  const dot = (id: string) => wrapper.find<HTMLElement>(`[data-pin-id="${id}"]`);
  const tap = (id: string) => vm.handleTap(dot(id).element);
  return { wrapper, dot, tap };
}

afterEach(() => vi.useRealTimers());

describe("MapPinsLayer select mode", () => {
  it("picks on a tap and never travels on one, however often the DM taps", () => {
    vi.useFakeTimers();
    const { wrapper, tap } = mountLayer({ selectedId: "hall" });
    expect(tap("hall")).toBe(true);
    vi.advanceTimersByTime(400);
    tap("hall");
    tap("mill");
    expect(wrapper.emitted("pin-select")).toEqual([["hall"], ["hall"], ["mill"]]);
    expect(wrapper.emitted("pin-go")).toBeUndefined();
  });

  it("travels on a double tap, which the frame's pointer capture keeps from arriving as a dblclick", () => {
    const { wrapper, tap } = mountLayer();
    tap("hall");
    tap("hall");
    expect(wrapper.emitted("pin-go")).toEqual([["hall"]]);
  });

  it("names the picked pin and travels from its Go there", async () => {
    const { wrapper, dot } = mountLayer({ selectedId: "hall" });
    expect(dot("hall").text()).toContain("Market Hall");
    expect(dot("mill").text()).toBe("");
    await dot("hall").find("button").trigger("click");
    expect(wrapper.emitted("pin-go")).toEqual([["hall"]]);
    // A plain selection dims nobody (frame 02).
    expect(dot("mill").classes()).not.toContain("opacity-55");
  });

  it("does not show names or travel on hover", async () => {
    const { wrapper, dot } = mountLayer();
    const enter = new Event("pointerenter");
    Object.defineProperty(enter, "pointerType", { value: "mouse" });
    dot("hall").element.dispatchEvent(enter);
    await wrapper.vm.$nextTick();
    expect(dot("hall").text()).toBe("");
  });

  it("names the lit pin with nowhere to go and dims the rest, but not the one picked (frame 07)", () => {
    const { wrapper, dot, tap } = mountLayer({ litId: "hall" });
    expect(dot("hall").text()).toBe("Market Hall");
    expect(dot("hall").find("button").exists()).toBe(false);
    expect(dot("mill").classes()).toContain("opacity-55");
    expect(dot("hall").classes()).not.toContain("opacity-55");
    tap("hall");
    tap("hall");
    expect(wrapper.emitted("pin-go")).toBeUndefined();
  });

  it("hands the measuring tool a waypoint instead of picking", () => {
    const { wrapper, tap } = mountLayer({ suppressActions: true, selectedId: "hall" });
    tap("hall");
    tap("hall");
    expect(wrapper.emitted("pin-click")).toEqual([["hall"], ["hall"]]);
    expect(wrapper.emitted("pin-select")).toBeUndefined();
    expect(wrapper.emitted("pin-go")).toBeUndefined();
    expect(wrapper.find("button").exists()).toBe(false);
  });

  it("dims nobody when the lit place has no pin on this map", () => {
    const { dot } = mountLayer({ litId: "elsewhere" });
    expect(dot("mill").classes()).not.toContain("opacity-55");
  });

  // A filled frame pans at any scale, so moving a pin would drag the map with it.
  it("asks the frame not to pan under a pin being moved, and only then", () => {
    expect(mountLayer({ mode: "edit" }).dot("hall").attributes("data-pan-lock")).toBeDefined();
    expect(mountLayer({ interaction: "hover" }).dot("hall").attributes("data-pan-lock")).toBeUndefined();
  });

  it("keeps the dot on its point at any zoom", () => {
    const { dot } = mountLayer({ scale: 0.25 });
    expect(dot("hall").element.style.transformOrigin).toBe("0 0");
    expect(dot("hall").element.style.transform).toBe("scale(4) translate(-50%, -50%)");
  });

  // Bug: a hover-mode dot drifted off its point once zoomed, its counter-scale turning about the middle of the box.
  it("counter-scales a hover-mode pin about its point too", () => {
    const { dot } = mountLayer({ interaction: "hover", scale: 4 });
    expect(dot("hall").element.style.transformOrigin).toBe("0 0");
  });

  // Players keep hover until story 9: the default must not become select.
  it("leaves hover mode as it was when no interaction is asked for", async () => {
    const { wrapper, dot, tap } = mountLayer({ interaction: undefined });
    tap("hall");
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted("pin-select")).toBeUndefined();
    expect(dot("hall").text()).toContain("Market Hall");
    tap("hall");
    expect(wrapper.emitted("pin-click")).toEqual([["hall"]]);
  });
});
