import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { ref } from "vue";
import MapBrushLayer from "@/mapwright/components/MapBrushLayer.vue";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { LAND_BRUSH, TOWN_BRUSH } from "@/mapwright/lib/brush/palettes";
import type { LandStrokeKind, Stroke, TownStrokeKind } from "@/mapwright/public/types";

// 400 CSS px show 800 m, centred on the origin: one px is 2 m, and (200, 141.375) is (0, 0).
const VIEW = { cx: 0, cy: 0, width: 800 };
const MID = 141.375;

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

function pane(on = true) {
  const strokes = ref<Stroke<TownStrokeKind>[]>([]);
  const brush = useMapBrush({ palette: TOWN_BRUSH, strokes: () => strokes.value, commit: (next) => (strokes.value = next), newId: () => "s" });
  brush.on.value = on;
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
  const wrapper = mount(MapBrushLayer, { props: { brush, canvas, view: VIEW, strokes: [] } });
  mounted.push(wrapper);
  const svg = wrapper.get('[data-testid="brush-layer"]').element as SVGSVGElement;
  const point = (type: string, x: number, pointerId = 1, button = 0) =>
    svg.dispatchEvent(new PointerEvent(type, { pointerId, button, clientX: x, clientY: MID, bubbles: true }));
  return { wrapper, svg, brush, strokes, point };
}

describe("MapBrushLayer", () => {
  it("takes no pointer and leaves the page scrollable while the brush is away or locked", async () => {
    const away = pane(false);
    expect(away.svg.style.pointerEvents).toBe("none");
    expect(away.svg.style.touchAction).not.toBe("none");
    const { svg, wrapper } = pane();
    expect([svg.style.pointerEvents, svg.style.touchAction]).toEqual(["auto", "none"]);
    await wrapper.setProps({ disabled: true });
    expect(svg.style.pointerEvents).toBe("none");
  });

  it("paints where the pointer went, in the recipe's metres", () => {
    const { strokes, point } = pane();
    point("pointerdown", 100);
    point("pointermove", 300);
    point("pointerup", 300);
    expect(strokes.value[0].paths).toEqual([[[-200, 0], [200, 0]]]);
  });

  it("ignores a second finger, which neither bends nor ends the stroke", () => {
    const { strokes, brush, point } = pane();
    point("pointerdown", 100, 1);
    point("pointerdown", 20, 2);
    point("pointermove", 380, 2);
    point("pointerup", 380, 2);
    expect(brush.draft.value).not.toBeNull();
    point("pointermove", 300, 1);
    point("pointerup", 300, 1);
    expect(strokes.value.map((s) => s.paths)).toEqual([[[[-200, 0], [200, 0]]]]);
  });

  it("keeps nothing of a stroke the browser cancels", () => {
    const { strokes, point } = pane();
    point("pointerdown", 100);
    point("pointermove", 300);
    point("pointercancel", 300);
    point("pointerup", 300);
    expect(strokes.value).toEqual([]);
  });

  it("does not paint with the right mouse button", () => {
    const { brush, point } = pane();
    point("pointerdown", 100, 1, 2);
    expect(brush.draft.value).toBeNull();
  });

  it("drops a stroke in flight when the screen locks under it", async () => {
    const { wrapper, strokes, point } = pane();
    point("pointerdown", 100);
    point("pointermove", 300);
    await wrapper.setProps({ disabled: true });
    point("pointerup", 300);
    expect(strokes.value).toEqual([]);
  });

  it("draws a cliff's hachures on the low side, right of the way it was drawn", async () => {
    const { wrapper } = pane();
    const cliff: Stroke<TownStrokeKind> = { id: "c", kind: "cliff", radius: 80, paths: [[[0, 0], [100, 0]]] };
    await wrapper.setProps({ strokes: [cliff] });
    // Drawn east with y running south, the right hand points down the screen: positive y.
    const ticks = wrapper.get("path").attributes("d")!;
    expect(ticks.startsWith("M16 0L16 9.6")).toBe(true);
  });

  it("colours and shades a land stroke by the land's palette", async () => {
    // Bug: a town-only colour table, leaving a land stroke uncoloured.
    const range: Stroke<LandStrokeKind> = { id: "r", kind: "range", radius: 12_000, paths: [[[0, 0], [100, 0]]] };
    const brush = useMapBrush<LandStrokeKind>({ palette: LAND_BRUSH, strokes: () => [range], commit: () => {}, newId: () => "s" });
    brush.on.value = true;
    const wrapper = mount(MapBrushLayer, { props: { brush, canvas: null, view: VIEW, strokes: [range] } });
    mounted.push(wrapper);
    const shape = wrapper.get('[data-kind="range"]');
    expect(shape.classes()).toContain("text-stone-900");
    expect(shape.get("polyline").attributes("stroke-width")).toBe("24000");
  });
});
