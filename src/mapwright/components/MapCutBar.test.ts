import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import MapCutBar from "@/mapwright/components/MapCutBar.vue";
import { useMapCut } from "@/mapwright/composables/useMapCut";
import { METRES_PER_SQUARE as M, type CutFrame } from "@/mapwright/lib/cut/frame";

vi.mock("@/lib/utils", async (load) => {
  let seed = 0;
  return { ...(await load<typeof import("@/lib/utils")>()), randomSeed: () => ++seed };
});

afterEach(() => vi.useRealTimers());

const PRESS = { tapSlopMetres: 1, metresPerPixel: 1 };

async function card(props: { disabled?: boolean; inBuilding?: boolean; nameFor?: (seed: number, frame: CutFrame) => Promise<string> } = {}) {
  const cut = useMapCut();
  cut.on.value = true;
  const wrapper = mount(MapCutBar, {
    props: {
      cut,
      units: "feet",
      parentName: "Wickhollow",
      nameFor: (seed: number, frame: CutFrame) => `Lane ${Math.round(frame.cx)} #${seed}`,
      closeUp: null,
      picture: 1,
      cuts: [{ id: "a", name: "Mill Lane", squares: 24 }],
      ...props,
    },
  });
  const tap = async (x: number) => {
    cut.begin([x, 0], PRESS);
    cut.end();
    await flushPromises();
  };
  const name = () => wrapper.get<HTMLInputElement>("#map-cut-name").element.value;
  const press = (label: string) => wrapper.findAll("button").find((button) => button.text() === label)!.trigger("click");
  const key = async (value: string, shiftKey = false) => {
    await wrapper.get('[data-testid="cut-closeup"]').trigger("keydown", { key: value, shiftKey });
    await flushPromises();
  };
  return { wrapper, cut, tap, name, press, key, made: () => wrapper.emitted("cut") };
}

describe("MapCutBar", () => {
  it("names the cut after where it is, but never over a name the DM typed", async () => {
    const { wrapper, tap, name, press } = await card();
    await tap(10);
    expect(name()).toContain("Lane 10");
    // Outside the frame, so a new square.
    await tap(500);
    expect(name()).toContain("Lane 500");
    const before = name();
    await wrapper.get('[aria-label="Roll another name"]').trigger("click");
    await flushPromises();
    expect(name()).not.toBe(before);
    await wrapper.get("#map-cut-name").setValue("Mum's");
    await tap(900);
    await press("Tavern");
    expect(name()).toBe("Mum's");
  });

  it("drops a looked-up name that arrives late, over a newer one or over typing", async () => {
    const answers: ((name: string) => void)[] = [];
    const { wrapper, tap, name } = await card({ nameFor: () => new Promise((resolve) => answers.push(resolve)) });
    await tap(10);
    await tap(500);
    answers[1]("Newer");
    answers[0]("Older");
    await flushPromises();
    expect(name()).toBe("Newer");
    await tap(900);
    await wrapper.get("#map-cut-name").setValue("Mum's");
    answers[2]("Looked up");
    await flushPromises();
    expect(name()).toBe("Mum's");
  });

  it.each([
    [true, "building"],
    [false, "wilds"],
  ])("with inBuilding %s cuts a %s, unless the DM picks", async (inBuilding, kind) => {
    const { tap, press, made } = await card({ inBuilding });
    await tap(10);
    await press("Cut it");
    expect(made()?.[0]).toEqual([{ name: expect.stringContaining("Lane 10"), location_type: kind, frame: { cx: 10, cy: 0, squares: 24 } }]);
    await tap(10);
    await press("Inn");
    await press("Cut it");
    expect(made()?.[1]).toMatchObject([{ location_type: "inn" }]);
  });

  it("drops the frame once cut, so it cannot be cut twice", async () => {
    const { wrapper, cut, tap, press } = await card();
    await tap(10);
    await press("Cut it");
    expect(cut.frame.value).toBeNull();
    expect(wrapper.text()).not.toContain("Cut it");
  });

  it.each([
    ["a blank name", { typedName: "   ", disabled: false }],
    ["a disabled card", { typedName: "Mill", disabled: true }],
  ])("cuts nothing with %s, by button or by Enter", async (_, { typedName, disabled }) => {
    const { wrapper, tap, press, key, made } = await card();
    await tap(10);
    await wrapper.get("#map-cut-name").setValue(typedName);
    await wrapper.setProps({ disabled });
    await press("Cut it");
    await key("Enter");
    expect(made()).toBeUndefined();
  });

  it("moves, resizes, cuts and drops from the keyboard", async () => {
    const { cut, tap, key, made } = await card();
    await tap(0);
    await key("ArrowRight");
    await key("ArrowUp", true);
    expect(cut.frame.value?.cx).toBeCloseTo(M);
    expect(cut.frame.value?.cy).toBeCloseTo(-5 * M);
    await key("+");
    expect(cut.squares.value).toBe(26);
    await key("-");
    await key("-");
    expect(cut.squares.value).toBe(22);
    await key("Enter");
    expect(made()).toHaveLength(1);
    await tap(0);
    await key("Escape");
    expect(cut.frame.value).toBeNull();
    expect(made()).toHaveLength(1);
  });

  it("asks for a close-up once the frame has rested, never while it is dragged", async () => {
    vi.useFakeTimers();
    const { wrapper, cut } = await card();
    const asked = () => wrapper.emitted("close-up") ?? [];
    cut.begin([0, 0], PRESS);
    cut.to([20 * M, 0]);
    await vi.advanceTimersByTimeAsync(500);
    expect(asked()).toHaveLength(0);
    cut.end();
    await vi.advanceTimersByTimeAsync(149);
    expect(asked()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toHaveLength(1);
    // A map drawn again needs its ground drawn again.
    await wrapper.setProps({ picture: 2 });
    await vi.advanceTimersByTimeAsync(150);
    expect(asked()).toHaveLength(2);
  });

  it("warns of a large map only past 130 ft, and removes the waiting cut asked for", async () => {
    const { wrapper, cut, press } = await card();
    cut.setSquares(26);
    await flushPromises();
    expect(wrapper.find('[role="note"]').exists()).toBe(false);
    cut.setSquares(28);
    await flushPromises();
    expect(wrapper.find('[role="note"]').exists()).toBe(true);
    await press("Remove");
    expect(wrapper.emitted("remove")).toEqual([["a"]]);
  });
});
