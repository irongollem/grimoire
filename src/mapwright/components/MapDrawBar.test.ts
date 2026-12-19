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

  it("shows the kept name again when the box is emptied, and says why", async () => {
    const { wrapper, button, tap, drawn } = bar();
    await button("District")!.trigger("click");
    await wrapper.get("input").setValue("Docks");
    for (const at of [[0, 0], [100, 0], [100, 100], [0, 0]] satisfies Point[]) await tap(...at);
    await button("Select")!.trigger("click");
    await tap(50, 0);
    await wrapper.get("input").setValue("  ");
    expect(drawn.value?.districts[0].name).toBe("Docks");
    await flushPromises();
    expect(wrapper.get("input").element.value).toBe("Docks");
    expect(wrapper.get('[role="status"]').text()).toBe("A district needs a name. It is still called Docks.");
  });

  it("leaves Enter to the button that has focus, and finishes the line when none has", async () => {
    // Bug: Enter on Undo finished the line as well, so the press added what it was meant to take back.
    const { wrapper, button, tap, drawn } = bar();
    document.body.appendChild(wrapper.element);
    await tap(0, 0);
    await tap(100, 0);
    (button("Undo")!.element as HTMLButtonElement).focus();
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    button("Undo")!.element.dispatchEvent(event);
    expect(drawn.value).toBeUndefined();
    expect(event.defaultPrevented).toBe(false);
    (document.activeElement as HTMLElement).blur();
    press("Enter");
    expect(drawn.value?.roads).toHaveLength(1);
    wrapper.element.remove();
  });

  it("answers Delete for the chosen drawing, and nothing while the screen is locked", async () => {
    const open = bar();
    await open.tap(0, 0);
    await open.tap(100, 0);
    press("Enter");
    expect(open.drawn.value?.roads).toHaveLength(1);
    await flushPromises();
    await open.button("Select")!.trigger("click");
    await open.tap(50, 0);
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
