import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { shallowRef } from "vue";
import MapDrawBar from "@/mapwright/components/MapDrawBar.vue";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import type { Drawn, Point } from "@/mapwright/public/types";

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

function bar(disabled = false) {
  const drawn = shallowRef<Drawn | undefined>();
  const draw = useMapDraw({ drawn: () => drawn.value, water: () => [], commit: (next) => (drawn.value = next), newId: () => "a" });
  draw.on.value = true;
  const wrapper = mount(MapDrawBar, { props: { draw, disabled } });
  mounted.push(wrapper);
  const button = (label: string) => wrapper.findAll("button").find((b) => b.text() === label);
  const tap = async (...at: Point) => {
    draw.begin(at, { tapSlopMetres: 5 });
    draw.end();
    await flushPromises();
  };
  return { wrapper, draw, drawn, button, tap };
}

const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

describe("MapDrawBar", () => {
  it("offers Done only for a line under way, and only once it is long enough", async () => {
    const { button, tap, drawn } = bar();
    expect(button("Done")).toBeUndefined();
    await tap(0, 0);
    expect(button("Done")!.attributes("disabled")).toBeDefined();
    await tap(100, 0);
    await button("Done")!.trigger("click");
    expect(drawn.value?.roads).toHaveLength(1);
    expect(button("Done")).toBeUndefined();
  });

  it("says why a bridge was not made", async () => {
    const { wrapper, button, tap } = bar();
    await button("Bridge")!.trigger("click");
    await tap(0, 0);
    await tap(100, 0);
    expect(wrapper.get('[role="status"]').text()).toBe("A bridge goes over water. Draw it across a river or lake.");
  });

  it("names the district from the box, and finishes it on Enter", async () => {
    const { wrapper, button, tap, drawn } = bar();
    await button("District")!.trigger("click");
    for (const at of [[0, 0], [100, 0], [100, 100]] satisfies Point[]) await tap(...at);
    const input = wrapper.get("input");
    await input.setValue("Docks");
    await input.trigger("keydown", { key: "Enter" });
    expect(drawn.value?.districts[0].name).toBe("Docks");
  });

  it("answers Delete for the chosen drawing, and nothing while the screen is locked", async () => {
    const open = bar();
    await open.tap(0, 0);
    await open.tap(100, 0);
    press("Enter");
    expect(open.drawn.value?.roads).toHaveLength(1);
    await flushPromises();
    press("Delete");
    expect(open.drawn.value).toBeUndefined();
    open.wrapper.unmount();

    const shut = bar(true);
    await shut.tap(0, 0);
    await shut.tap(100, 0);
    press("Enter");
    expect(shut.drawn.value).toBeUndefined();
    expect(shut.button("Undo")!.attributes("disabled")).toBeDefined();
  });
});
