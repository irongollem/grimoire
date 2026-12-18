import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { shallowRef } from "vue";
import MapDrawLayer from "@/mapwright/components/MapDrawLayer.vue";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import type { Hand } from "@/mapwright/public/ink";
import type { Drawn } from "@/mapwright/public/types";

const all: Drawn = {
  roads: [{ id: "r", class: "trail", points: [[0, 0], [100, 0]] }],
  walls: [{ id: "w", kind: "stone", closed: true, points: [[0, 0], [100, 0], [100, 100]] }],
  bridges: [{ id: "b", from: [0, 0], to: [50, 0] }],
  districts: [{ id: "d", name: "Docks", ring: [[0, 0], [100, 0], [100, 100]] }],
};

function canvas() {
  const element = document.createElement("canvas");
  element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
  return element;
}

function layer(hand: Hand = "surveyor", disabled = false, more: { water?: [] } = {}) {
  const drawn = shallowRef<Drawn | undefined>(all);
  const draw = useMapDraw({ drawn: () => drawn.value, water: () => more.water, commit: (next) => (drawn.value = next), newId: () => "a" });
  const wrapper = mount(MapDrawLayer, {
    props: { draw, canvas: canvas(), view: { cx: 0, cy: 0, width: 800 }, hand, disabled },
  });
  const path = (key: string) => wrapper.get(`[data-drawn="${key}"] path`).attributes("d")!;
  const pane = () => (wrapper.get("svg").element as SVGSVGElement).style.pointerEvents;
  return { wrapper, draw, path, pane };
}

describe("MapDrawLayer", () => {
  it("takes no pointer with the tool away, and shows all four kinds with it out", async () => {
    const { wrapper, draw, pane } = layer();
    expect(pane()).toBe("none");
    draw.on.value = true;
    await flushPromises();
    expect(wrapper.findAll("[data-drawn]")).toHaveLength(4);
    expect(wrapper.get('[data-drawn="district:d"]').text()).toBe("Docks");
    expect(pane()).toBe("auto");
  });

  it("leaves the box being typed in when the map is pressed, so its name is taken", async () => {
    // Bug: the district's name box keeps focus, never fires change, and the ring is refused as unnamed.
    const { wrapper, draw } = layer();
    draw.on.value = true;
    await flushPromises();
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    wrapper.get("svg").element.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, button: 0, bubbles: true }));
    expect(document.activeElement).not.toBe(input);
    input.remove();
  });

  it("takes no pointer while the screen is locked", async () => {
    const { draw, pane } = layer("surveyor", true);
    draw.on.value = true;
    await flushPromises();
    expect(pane()).toBe("none");
  });

  it("shows nothing with the tool away, the picture carrying it, save a stranded bridge", async () => {
    const carried = layer();
    expect(carried.wrapper.findAll("[data-drawn]")).toHaveLength(0);
    carried.draw.on.value = true;
    await flushPromises();
    expect(carried.wrapper.findAll("[data-drawn]")).toHaveLength(4);
    const lost = layer("surveyor", false, { water: [] });
    expect(lost.wrapper.findAll("[data-drawn]")).toHaveLength(1);
    expect(lost.wrapper.get('[data-drawn="bridge:b"]').attributes("data-stranded")).toBe("true");
  });

  it("drops the line in hand when the screen locks", async () => {
    const { wrapper, draw } = layer();
    draw.on.value = true;
    draw.begin([300, 0], { tapSlopMetres: 3 });
    draw.end();
    expect(draw.draft.value).not.toBeNull();
    await wrapper.setProps({ disabled: true });
    expect(draw.draft.value).toBeNull();
  });

  it("rules straight for the Surveyor and wavers for the Quill, the same every time, closing a ring", async () => {
    const inked = async (hand?: Hand) => {
      const made = layer(hand);
      made.draw.on.value = true;
      await flushPromises();
      return made;
    };
    expect((await inked()).path("road:r")).toBe("M0 0L100 0");
    expect((await inked()).path("wall:w")).toBe("M0 0L100 0L100 100L0 0");
    const rough = (await inked("quill")).path("road:r");
    expect(rough).not.toBe("M0 0L100 0");
    expect(rough.split("L").length).toBeGreaterThan(5);
    expect((await inked("quill")).path("road:r")).toBe(rough);
  });

  it("marks the chosen drawing and its points, only while the tool is out", async () => {
    const { wrapper, draw } = layer();
    draw.on.value = true;
    draw.mode.value = "select";
    draw.begin([50, 0], { tapSlopMetres: 3 });
    draw.end();
    await flushPromises();
    expect(wrapper.findAll('[data-testid="draw-halo"]')).toHaveLength(1);
    expect(wrapper.findAll("[data-handle]").length).toBeGreaterThan(1);
    draw.on.value = false;
    await flushPromises();
    expect(wrapper.find('[data-testid="draw-halo"]').exists()).toBe(false);
    expect(wrapper.find("[data-handle]").exists()).toBe(false);
  });
});
