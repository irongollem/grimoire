import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { config, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import MapFrame from "./MapFrame.vue";
import { buildMapStack } from "@/lib/locations/mapStack";
import type { Insets, MapRest, Point } from "@/lib/locations/mapPose";

config.global.stubs = { ...config.global.stubs, AiImageBadge: true };

const stackFor = (mapUrl: string) =>
  buildMapStack({ map_url: mapUrl, grid_calibration: null, map_layer_url: null, map_layer_stand_url: null, map_layer_calibration: null, plan_size: null });

type Props = { fill?: boolean; free?: Insets; rest?: MapRest; focus?: Point | null; reveal?: Point | null; controls?: boolean };

const rect = (width: number, height: number) =>
  ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

const mounted: VueWrapper[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
beforeEach(() => setActivePinia(createPinia()));

/** A 1200x800 frame whose 2000x1000 map has just loaded. */
async function mountFrame(props: Props = {}) {
  const wrapper = mount(MapFrame, {
    props: { stack: stackFor("https://example.test/map.webp"), ...props },
    attachTo: document.body,
  });
  mounted.push(wrapper);
  const frame = wrapper.find<HTMLElement>("div.select-none").element;
  const container = frame.firstElementChild as HTMLElement;
  frame.getBoundingClientRect = () => rect(1200, 800);
  const img = wrapper.find("img");
  Object.defineProperties(img.element, { naturalWidth: { value: 2000, configurable: true }, naturalHeight: { value: 1000, configurable: true } });
  await img.trigger("load");
  const at = () => {
    const [, x, y, scale] = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0(?:px)?\) scale\(([\d.]+)\)/.exec(container.style.transform)!;
    return { x: Number(x), y: Number(y), scale: Number(scale) };
  };
  return { wrapper, frame, container, at };
}

const pointer = (type: string, x: number, y: number) => {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(ev, { pointerId: { value: 1 }, clientX: { value: x }, clientY: { value: y } });
  return ev;
};
const drag = async (frame: HTMLElement, dx: number, dy: number) => {
  frame.dispatchEvent(pointer("pointerdown", 100, 100));
  frame.dispatchEvent(pointer("pointermove", 100 + dx, 100 + dy));
  frame.dispatchEvent(pointer("pointerup", 100 + dx, 100 + dy));
  await flushPromises();
};
const wheel = async (frame: HTMLElement, deltaY: number) => {
  const ev = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
  Object.defineProperties(ev, { ctrlKey: { value: false }, clientX: { value: 300 }, clientY: { value: 200 } });
  frame.dispatchEvent(ev);
  await flushPromises();
  return ev;
};

describe("MapFrame without fill", () => {
  // SiteExploreView, the quest handoff, the AI table and the players' panel all
  // mount this frame in the page; none of them may move because fill exists.
  it("stays the card it was: natural pose, own buttons, page scroll, no drag at rest", async () => {
    const { wrapper, frame, container, at } = await mountFrame({ free: { top: 0, right: 400, bottom: 0, left: 0 }, focus: { x: 0, y: 0 } });

    expect(at()).toEqual({ x: 0, y: 0, scale: 1 });
    expect(frame.className).toContain("relative rounded-lg border");
    expect(frame.className).not.toContain("inset-0");
    expect(container.className).toBe("relative max-w-full mx-auto w-fit");
    expect(container.style.width).toBe("");
    expect(container.style.opacity).toBe("");
    expect(container.style.transition).toBe("transform 0.2s ease-out");
    expect(wrapper.findAll("button").map((b) => b.text())).toEqual(["+", "−"]);

    expect((await wheel(frame, -300)).defaultPrevented).toBe(false);
    await drag(frame, 80, 0);
    expect(at()).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

describe("MapFrame fill", () => {
  const free = { top: 0, right: 400, bottom: 0, left: 0 };

  it("rests covering the frame, centred in what the cards leave free", async () => {
    const { container, at } = await mountFrame({ fill: true, free });
    // Cover 0.8, so the map is 1600x800; the free centre is (400, 400).
    expect(at()).toEqual({ x: -400, y: 0, scale: 0.8 });
    expect(container.style.width).toBe("2000px");
    expect(container.style.opacity).toBe("");
    // The first aim must land, not fly in from the corner.
    expect(container.style.transition).toBe("none");
  });

  it("keeps the AI label inside the free rect, where no card covers it", async () => {
    const { wrapper } = await mountFrame({ fill: true, free });
    const host = wrapper.findComponent({ name: "AiImageBadge" }).element.parentElement!;
    expect([host.style.left, host.style.width, host.style.height]).toEqual(["0px", "800px", "800px"]);
  });

  it("does not place the map in a frame that has no size yet", async () => {
    const wrapper = mount(MapFrame, { props: { stack: stackFor("https://example.test/map.webp"), fill: true } });
    mounted.push(wrapper);
    const img = wrapper.find("img");
    Object.defineProperties(img.element, { naturalWidth: { value: 2000 }, naturalHeight: { value: 1000 } });
    await img.trigger("load");
    const container = wrapper.find<HTMLElement>("div.select-none").element.firstElementChild as HTMLElement;
    expect(container.style.opacity).toBe("0");
  });

  it("zooms on a plain wheel, about the cursor", async () => {
    const { frame, at } = await mountFrame({ fill: true });
    const before = at();
    expect((await wheel(frame, -100)).defaultPrevented).toBe(true);
    const after = at();
    expect(after.scale).toBeGreaterThan(before.scale);
    expect((300 - after.x) / after.scale).toBeCloseTo((300 - before.x) / before.scale);
  });

  it("pans at rest, and still reports a tap that wandered under six pixels", async () => {
    const { wrapper, frame, at } = await mountFrame({ fill: true });
    const before = at();
    await drag(frame, 4, 3);
    expect(at()).toEqual(before);
    expect(wrapper.emitted("tap")).toHaveLength(1);
    await drag(frame, 80, -20);
    expect(at()).toMatchObject({ x: before.x + 80, y: before.y - 20 });
    expect(wrapper.emitted("tap")).toHaveLength(1);
  });

  it("does not pan when the drag starts on something dragged by itself (a pin being moved)", async () => {
    const { frame, container, at } = await mountFrame({ fill: true });
    const pin = document.createElement("div");
    pin.setAttribute("data-pan-lock", "");
    container.appendChild(pin);
    const before = at();
    pin.dispatchEvent(pointer("pointerdown", 100, 100));
    frame.dispatchEvent(pointer("pointermove", 180, 100));
    frame.dispatchEvent(pointer("pointerup", 180, 100));
    await flushPromises();
    expect(at()).toEqual(before);
  });

  it("re-centres the picked pin when a card opens, and keeps a hand pan when nothing really changed", async () => {
    const { wrapper, frame, at } = await mountFrame({ fill: true, focus: { x: 0, y: 0 } });
    expect(at()).toEqual({ x: 600, y: 400, scale: 0.8 });
    await drag(frame, 50, 0);
    // An equal inset and focus rebuilt by the parent.
    await wrapper.setProps({ free: { top: 0, right: 0, bottom: 0, left: 0 }, focus: { x: 0, y: 0 } });
    expect(at().x).toBe(650);
    await wrapper.setProps({ free });
    expect(at()).toEqual({ x: 400, y: 400, scale: 0.8 });
  });

  // Bug: a lit room recentring a plan that already fits (frame 06 shows the whole plan), or one out of sight staying so.
  it("brings a revealed point into view only when it is out of sight", async () => {
    const { wrapper, at } = await mountFrame({ fill: true });
    const rest = at();
    // Middle of a map that fills the frame: in sight, so the map stays.
    await wrapper.setProps({ reveal: { x: 0.5, y: 0.5 } });
    expect(at()).toEqual(rest);
    // Zoomed in on the middle, the map's left edge is far out of sight: revealing it centres it.
    (wrapper.vm as unknown as { zoomBy: (f: number) => void }).zoomBy(3);
    await wrapper.vm.$nextTick();
    await wrapper.setProps({ reveal: { x: 0, y: 0.5 } });
    const after = at();
    expect(after.x + 0 * 2000 * after.scale).toBeCloseTo(600);
  });

  it("moves a hand-panned map with the free rect when no pin is picked", async () => {
    const { wrapper, frame, at } = await mountFrame({ fill: true });
    await drag(frame, 30, 0);
    const panned = at();
    await wrapper.setProps({ free });
    expect(at()).toEqual({ ...panned, x: panned.x - 200 });
  });

  it("centres a newly picked pin at the scale the DM is at, and fit goes back to rest on it", async () => {
    const { wrapper, frame, at } = await mountFrame({ fill: true });
    await wheel(frame, -200);
    const { scale } = at();
    await wrapper.setProps({ focus: { x: 1, y: 0.5 } });
    expect(at().scale).toBe(scale);
    expect(at().x).toBeCloseTo(600 - 2000 * scale);
    (wrapper.vm as unknown as { fit: () => void }).fit();
    await wrapper.vm.$nextTick();
    expect(at()).toEqual({ x: -1000, y: 0, scale: 0.8 });
  });

  // Place all on a phone switches a cover map to contain so every ghost is reachable; Accept switches it back.
  it("aims the map again when how it rests changes, and back again when it changes back", async () => {
    const { wrapper, at } = await mountFrame({ fill: true, rest: "cover" });
    expect(at()).toEqual({ x: -200, y: 0, scale: 0.8 });
    await wrapper.setProps({ rest: "contain" });
    await flushPromises();
    expect(at()).toEqual({ x: 0, y: 100, scale: 0.6 });
    await wrapper.setProps({ rest: "cover" });
    await flushPromises();
    expect(at()).toEqual({ x: -200, y: 0, scale: 0.8 });
  });

  it("aims a new map afresh rather than keeping the last one's pan", async () => {
    const { wrapper, frame, at } = await mountFrame({ fill: true });
    await drag(frame, 90, 40);
    await wrapper.setProps({ stack: stackFor("https://example.test/other.webp") });
    const img = wrapper.find("img");
    Object.defineProperties(img.element, { naturalWidth: { value: 1200 }, naturalHeight: { value: 800 } });
    await img.trigger("load");
    expect(at()).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("zooms the map bar's buttons about the free centre and reports the box it covers", async () => {
    const { wrapper, at } = await mountFrame({ fill: true, free, controls: false });
    expect(wrapper.findAll("button")).toHaveLength(0);
    const vm = wrapper.vm as unknown as { zoomBy: (f: number) => void; contentBox: () => object };
    expect(vm.contentBox()).toEqual({ x: -400, y: 0, width: 1600, height: 800 });
    const before = at();
    vm.zoomBy(1.5);
    await wrapper.vm.$nextTick();
    expect((400 - at().x) / at().scale).toBeCloseTo((400 - before.x) / before.scale);
  });
});

describe("MapFrame fill while the page's layout settles", () => {
  const observers: Array<() => void> = [];
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  const resize = async (frame: HTMLElement, width: number, height: number) => {
    frame.getBoundingClientRect = () => rect(width, height);
    observers.forEach((callback) => callback());
    await flushPromises();
  };

  // The first load of a place: the map is aimed in a frame that is not yet its final size (the layout is still
  // settling), so it rested small with the sheet's title box showing, where every later load covers the table.
  it("refits a map still at rest when the frame turns out bigger than it was at the first aim", async () => {
    const { frame, at } = await mountFrame({ fill: true });
    await resize(frame, 600, 400);
    expect(at().scale).toBeCloseTo(0.4);
    await resize(frame, 1200, 800);
    expect(at()).toEqual({ x: -200, y: 0, scale: 0.8 });
  });

  it("leaves a map the DM has panned where it is when the frame resizes", async () => {
    const { frame, at } = await mountFrame({ fill: true });
    await drag(frame, 90, 40);
    const panned = at();
    await resize(frame, 1000, 700);
    // The pan moves with the middle of the room (as it always did) and keeps its zoom: no refit to 0.7.
    expect(at()).toEqual({ x: panned.x - 100, y: panned.y - 50, scale: panned.scale });
  });
});
