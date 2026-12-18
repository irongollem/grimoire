import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { ref } from "vue";
import MapBrushBar from "@/mapwright/components/MapBrushBar.vue";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { LAND_BRUSH, TOWN_BRUSH } from "@/mapwright/lib/brush/palettes";
import type { LandStrokeKind, Stroke, TownStrokeKind } from "@/mapwright/public/types";

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

const lake: Stroke<TownStrokeKind> = { id: "a", kind: "water", radius: 60, paths: [[[0, 0]]] };

function bar(props: { disabled?: boolean; units?: "feet" | "metres" } = {}) {
  const strokes = ref<Stroke<TownStrokeKind>[]>([lake]);
  const brush = useMapBrush({ palette: TOWN_BRUSH, strokes: () => strokes.value, commit: (next) => (strokes.value = next), newId: () => "b" });
  const wrapper = mount(MapBrushBar, { props: { brush, units: props.units ?? "metres", disabled: props.disabled } });
  mounted.push(wrapper);
  const button = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!;
  /** A tap on the lake: selects it. */
  const select = () => {
    brush.begin([0, 0], { tapSlopMetres: 5 });
    brush.end();
  };
  return { wrapper, brush, strokes, button, select };
}

const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

describe("MapBrushBar", () => {
  it("answers [ ] and Delete only while the brush is out", async () => {
    const { brush, strokes, select } = bar();
    press("]");
    expect(brush.radius.value).toBe(30);
    brush.on.value = true;
    await flushPromises();
    press("]");
    expect(brush.radius.value).toBe(40);
    select();
    press("Delete");
    expect(strokes.value).toEqual([]);
  });

  it("answers no key while the screen is locked", async () => {
    const { brush } = bar({ disabled: true });
    brush.on.value = true;
    await flushPromises();
    press("]");
    expect(brush.radius.value).toBe(30);
  });

  it("drops the stroke in flight on Escape", async () => {
    const { brush } = bar();
    brush.on.value = true;
    brush.begin([500, 500], { tapSlopMetres: 5 });
    await flushPromises();
    press("Escape");
    expect(brush.draft.value).toBeNull();
  });

  it("holds the kind and size to the selected stroke's while extending it", async () => {
    const { wrapper, brush, button, select } = bar();
    brush.on.value = true;
    await flushPromises();
    expect(button("Extend selected").attributes("disabled")).toBeDefined();
    expect(button("Delete").attributes("disabled")).toBeDefined();
    select();
    await flushPromises();
    await button("Extend selected").trigger("click");
    expect(button("River").attributes("disabled")).toBeDefined();
    expect(wrapper.get('input[type="range"]').attributes("disabled")).toBeDefined();
  });

  it.each([
    ["metres", "60 m"],
    ["feet", "195 ft"],
  ] as const)("says the painted width in %s, twice the radius", async (units, text) => {
    const { wrapper, brush } = bar({ units });
    brush.on.value = true;
    await flushPromises();
    expect(wrapper.text()).toContain(text);
  });

  it("says why a line too short to keep painted nothing", async () => {
    const { wrapper, brush, button } = bar();
    brush.on.value = true;
    await flushPromises();
    await button("River").trigger("click");
    brush.begin([500, 500], { tapSlopMetres: 5 });
    brush.to([510, 500]);
    brush.end();
    await flushPromises();
    expect(wrapper.text()).toContain("Too short.");
  });

  it("offers a land its own kinds, sized in miles", async () => {
    // Bug: the town's six buttons and feet on a land.
    const brush = useMapBrush<LandStrokeKind>({ palette: LAND_BRUSH, strokes: () => [], commit: () => {}, newId: () => "b" });
    const wrapper = mount(MapBrushBar, { props: { brush, units: "feet" } });
    mounted.push(wrapper);
    brush.on.value = true;
    await flushPromises();
    const labels = wrapper.findAll("button").map((b) => b.text());
    expect(labels.slice(0, 6)).toEqual(["Sea", "Land", "Mountains", "Forest", "Desert", "Ice"]);
    expect(wrapper.text()).toContain("20 mi");
  });
});
