import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import MapCutLayer from "@/mapwright/components/MapCutLayer.vue";
import { useMapCut } from "@/mapwright/composables/useMapCut";

// 400 CSS px show 800 m, centred on the origin: one px is 2 m, and (200, 141.375) is (0, 0).
const VIEW = { cx: 0, cy: 0, width: 800 };

afterEach(() => vi.restoreAllMocks());

function layer(props: { disabled?: boolean } = {}) {
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 282.75 } as DOMRect);
  const cut = useMapCut();
  cut.on.value = true;
  const wrapper = mount(MapCutLayer, { props: { cut, canvas, view: VIEW, units: "feet", ...props } });
  const pointer = async (type: string, x: number, y: number) => {
    await wrapper.trigger(type, { pointerId: 1, button: 0, clientX: x, clientY: y });
  };
  return { wrapper, cut, pointer };
}

describe("MapCutLayer", () => {
  it("frames the tapped spot in metres and writes its size", async () => {
    // Bug: client pixels taken for metres.
    const { wrapper, cut, pointer } = layer();
    await pointer("pointerdown", 250, 141.375);
    await pointer("pointerup", 250, 141.375);
    expect(cut.frame.value).toEqual({ cx: 100, cy: 0, squares: 24 });
    expect(wrapper.get('[data-testid="cut-size"]').text()).toBe("120 ft");
    expect(wrapper.findAll('[data-testid="cut-handle"]')).toHaveLength(4);
  });

  it("takes nothing while the screen is busy, and lets go of a drag in flight", async () => {
    const busy = layer({ disabled: true });
    await busy.pointer("pointerdown", 250, 141);
    await busy.pointer("pointerup", 250, 141);
    expect(busy.cut.frame.value).toBeNull();

    const midway = layer();
    await midway.pointer("pointerdown", 100, 100);
    await midway.pointer("pointermove", 200, 100);
    expect(midway.cut.frame.value).not.toBeNull();
    await midway.wrapper.setProps({ disabled: true });
    await nextTick();
    expect(midway.cut.frame.value).toBeNull();
  });
});
