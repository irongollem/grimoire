import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import MapMarksLayer from "@/mapwright/components/MapMarksLayer.vue";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { TOWN_RING } from "@/mapwright/lib/lock/lockRing";
import type { TownPinKind } from "@/mapwright/public/town";
import type { Pin } from "@/mapwright/public/types";

// 400 CSS px show 800 m, centred on the origin: one px is 2 m, and (200, 141.375) is (0, 0).
const VIEW = { cx: 0, cy: 0, width: 800 };
const MID = 141.375;

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

function pane(options: { locks: boolean } = { locks: true }) {
  let pins: Pin<TownPinKind>[] = [];
  const take = vi.fn(() => new Promise<never>(() => {}));
  const locks = useMapLocks({ locks: () => [], town: () => null, ready: () => true, take, isWhole: () => true, ring: TOWN_RING, fits: () => true, commit: () => {}, newId: () => "l" });
  const places = usePlacePins({
    recipePins: () => pins,
    rowPins: () => [],
    places: () => [{ id: "inn", name: "The Gull", location_type: "inn", image_url: null }],
    storedView: () => null,
    view: () => VIEW,
    commit: (next) => (pins = next),
    newId: () => "n",
    maxCoord: 2500,
  });
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
  const wrapper = mount(MapMarksLayer, {
    props: { ...(options.locks && { locks, lockList: [] }), pins: places, canvas, view: VIEW },
  });
  mounted.push(wrapper);
  const svg = wrapper.get('[data-testid="marks-layer"]').element as SVGSVGElement;
  const point = (type: string, x: number, y = MID) =>
    svg.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
  return { wrapper, svg, locks, places, take, point, pins: () => pins };
}

describe("MapMarksLayer", () => {
  it("takes the pointer only for the lock or places tool, and never while the screen is locked", async () => {
    // Bug: the pane swallowing the brush's strokes, or the page's scroll, with no tool out.
    const { svg, locks, wrapper } = pane();
    expect([svg.style.pointerEvents, svg.style.touchAction]).toEqual(["none", "auto"]);
    locks.on.value = true;
    await wrapper.vm.$nextTick();
    expect([svg.style.pointerEvents, svg.style.touchAction]).toEqual(["auto", "none"]);
    await wrapper.setProps({ disabled: true });
    expect(svg.style.pointerEvents).toBe("none");
  });

  it("drops a half-made mark when the screen locks under it", async () => {
    // Bug: a ring or a pin finishing on a map that is being saved.
    const { locks, places, point, pins, wrapper } = pane();
    locks.on.value = true;
    await wrapper.vm.$nextTick();
    point("pointerdown", 100, 50);
    point("pointermove", 300, 50);
    await wrapper.setProps({ disabled: true });
    expect(locks.draft.value).toBeNull();
    point("pointerup", 300, 50);

    await wrapper.setProps({ disabled: false });
    locks.on.value = false;
    places.on.value = true;
    places.chosen.value = "inn";
    await wrapper.vm.$nextTick();
    point("pointerdown", 300);
    await wrapper.setProps({ disabled: true });
    point("pointerup", 300);
    expect(pins()).toEqual([]);
  });

  it("puts the chosen place where the map was tapped, and shows its name", async () => {
    const { places, point, pins, wrapper } = pane();
    places.on.value = true;
    places.chosen.value = "inn";
    await wrapper.vm.$nextTick();
    point("pointerdown", 300);
    point("pointerup", 300);
    expect(pins()).toMatchObject([{ locationId: "inn", x: 200, y: 0 }]);
    await wrapper.vm.$nextTick();
    expect(wrapper.get('[data-label="inn"]').text()).toBe("The Gull");
  });

  it("asks for a lock of the ring the pointer drew", async () => {
    const { locks, point, take, wrapper } = pane();
    locks.on.value = true;
    await wrapper.vm.$nextTick();
    point("pointerdown", 100, 50);
    point("pointermove", 300, 50);
    point("pointermove", 300, 200);
    point("pointerup", 300, 200);
    expect(take).toHaveBeenCalledWith("l", [
      [-200, -182.7],
      [200, -182.7],
      [200, 117.3],
    ]);
  });
});

describe("MapMarksLayer, on a map with no locks", () => {
  it("still places pins, and drops a half-made one when the screen locks", async () => {
    // Bug: a land's pane reaching for locks it does not have, so a tap places nothing or the pane throws.
    const { places, point, pins, wrapper } = pane({ locks: false });
    places.on.value = true;
    places.chosen.value = "inn";
    await wrapper.vm.$nextTick();
    point("pointerdown", 300);
    await wrapper.setProps({ disabled: true });
    point("pointerup", 300);
    expect(pins()).toEqual([]);
    await wrapper.setProps({ disabled: false });
    point("pointerdown", 300);
    point("pointerup", 300);
    expect(pins()).toMatchObject([{ locationId: "inn" }]);
  });
});

describe("MapMarksLayer, what is held", () => {
  it("strokes the whole held stretch while the Lock is in hand, and not otherwise", async () => {
    // Bug: a DM who cannot see what a ring holds, or lock-coloured lines left over the map under another tool.
    const { wrapper, locks } = pane();
    await wrapper.setProps({ held: [{ id: "h", lines: [[[0, 0], [10, 0]], [[0, 5], [10, 5]]] }] });
    expect(wrapper.findAll('[data-held="h"] polyline')).toHaveLength(0);
    locks.on.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('[data-held="h"] polyline').map((p) => p.attributes("points"))).toEqual(["0,0 10,0", "0,5 10,5"]);
  });
});

describe("MapMarksLayer, what was tapped", () => {
  it("outlines it", async () => {
    const { wrapper } = pane();
    expect(wrapper.findAll('[data-testid="tapped"]')).toHaveLength(0);
    await wrapper.setProps({ outline: [[[0, 0], [1, 0], [1, 1]]] });
    expect(wrapper.get('[data-testid="tapped"]').attributes("points")).toBe("0,0 1,0 1,1");
  });
});
