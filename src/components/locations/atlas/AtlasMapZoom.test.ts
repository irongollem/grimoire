import { describe, it, expect, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import AtlasMapZoom from "./AtlasMapZoom.vue";
import { buildMapStack } from "@/lib/locations/mapStack";
import type { ZoomPlan } from "@/lib/locations/mapZoom";

// A blank grid needs no image to decode: 10x5 and 20x10 cells.
const blank = (cols: number) =>
  buildMapStack({ map_url: null, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: { cols, rows: cols / 2 } });

const plan = (direction: "in" | "out"): ZoomPlan => ({
  direction,
  from: blank(10),
  to: blank(20),
  origin: "25% 50%",
  anchor: { x: 0.25, y: 0.5 },
  targetId: "there",
});

afterEach(() => vi.unstubAllGlobals());

async function mountZoom(direction: "in" | "out") {
  setActivePinia(createPinia());
  const fromBox = { x: 100, y: 40, width: 800, height: 400 };
  const toBox = { x: 200, y: 0, width: 400, height: 200 };
  const wrapper = mount(AtlasMapZoom, { props: { plan: plan(direction), fill: { fromBox, toBoxFor: () => toBox } } });
  await flushPromises();
  return wrapper;
}

/** An image that never decodes: `complete` with no natural size. */
class BrokenImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  naturalHeight = 0;
  set src(_url: string) {
    queueMicrotask(() => this.onerror?.());
  }
}

describe("AtlasMapZoom on the filled table", () => {
  it.each([
    // Going in the pin is on the departing map: (100 + 0.25 * 800, 40 + 0.5 * 400).
    ["in", "300px 240px"],
    // Going out it is on the arriving one: (200 + 0.25 * 400, 0 + 0.5 * 200).
    ["out", "300px 100px"],
  ] as const)("zooming %s turns both maps about the pin's point on screen", async (direction, origin) => {
    const wrapper = await mountZoom(direction);
    const layers = wrapper.findAll<HTMLElement>(".will-change-transform");
    expect(layers.map((layer) => layer.element.style.transformOrigin)).toEqual([origin, origin]);
    // Each map sits where the frame has it, scaled from its natural width.
    const boxes = layers.map((layer) => (layer.element.firstElementChild as HTMLElement).style);
    const fromWidth = Number.parseFloat(boxes[0]!.width);
    expect(boxes[0]!.transform).toBe(`translate(100px, 40px) scale(${800 / fromWidth})`);
    expect(boxes[1]!.transform).toBe(`translate(200px, 0px) scale(${400 / Number.parseFloat(boxes[1]!.width)})`);
  });

  it("gives up the animation, not the journey, when a map cannot be measured", async () => {
    vi.stubGlobal("Image", BrokenImage);
    setActivePinia(createPinia());
    const broken = buildMapStack({ map_url: "/gone.webp", grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null });
    const box = { x: 0, y: 0, width: 100, height: 100 };
    const wrapper = mount(AtlasMapZoom, { props: { plan: { ...plan("in"), to: broken }, fill: { fromBox: box, toBoxFor: () => box } } });
    await flushPromises();
    expect(wrapper.emitted("done")).toHaveLength(1);
  });
});
