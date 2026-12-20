import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import MapCutBar from "@/mapwright/components/MapCutBar.vue";
import type { PickBuilding } from "@/mapwright/composables/useCutSession";
import { closeUpView, useMapCut } from "@/mapwright/composables/useMapCut";
import { METRES_PER_SQUARE as M, type CutFrame } from "@/mapwright/lib/cut/frame";

vi.mock("@/lib/utils", async (load) => {
  let seed = 0;
  return { ...(await load<typeof import("@/lib/utils")>()), randomSeed: () => ++seed };
});

afterEach(() => vi.useRealTimers());

const PRESS = { tapSlopMetres: 1, metresPerPixel: 1 };

const building = (id: string, name: string, x: number): PickBuilding => ({
  id,
  name,
  rings: [[[x, 1], [x + 2, 1], [x + 2, 3], [x, 3]]],
  at: [x + 0.5, 1.5],
});
const HOUSES = [building("h1", "House", 1), building("m", "Mill", 5), building("h2", "House", 9)];

async function card(
  props: {
    disabled?: boolean;
    inBuilding?: boolean;
    nameFor?: (seed: number, frame: CutFrame) => Promise<string>;
    buildingsAt?: (frame: CutFrame) => Promise<PickBuilding[] | null>;
  } = {},
) {
  const cut = useMapCut();
  cut.on.value = true;
  const wrapper = mount(MapCutBar, {
    props: {
      cut,
      units: "feet",
      parentName: "Wickhollow",
      nameFor: (seed: number, frame: CutFrame) => `Lane ${Math.round(frame.cx)} #${seed}`,
      buildingsAt: async () => [],
      closeUp: null,
      picture: 1,
      cuts: [{ id: "a", name: "Mill Lane", squares: 24, rooms: 0 }],
      ...props,
    },
  });
  const tap = async (x: number) => {
    cut.begin([x, 0], PRESS);
    cut.end();
    await flushPromises();
  };
  const name = () => wrapper.get<HTMLInputElement>("#map-cut-name").element.value;
  const press = async (label: string) => {
    await wrapper.findAll("button").find((button) => button.text() === label)!.trigger("click");
    await flushPromises();
  };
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
    expect(made()?.[0]).toEqual([{ name: expect.stringContaining("Lane 10"), location_type: kind, frame: { cx: 10, cy: 0, squares: 24 }, rooms: [] }]);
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

  type Card = Awaited<ReturnType<typeof card>>;
  const boxes = ({ wrapper }: Card) => wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
  const picking = ({ wrapper }: Card) => wrapper.find('[data-testid="cut-pick"]').exists();

  async function atPick(props: Parameters<typeof card>[0] = {}) {
    const c = await card({ buildingsAt: async () => HOUSES, ...props });
    await c.tap(10);
    await c.press("Cut it");
    return c;
  }

  it("asks for the rooms before cutting, with none picked (bug: cut at once, or every house made a room)", async () => {
    const c = await atPick();
    expect(c.made()).toBeUndefined();
    expect(boxes(c).map((box) => box.element.checked)).toEqual([false, false, false]);
    await c.press("Make the battle map");
    expect(c.made()).toMatchObject([[{ name: expect.stringContaining("Lane 10"), rooms: [] }]]);
    expect(c.cut.frame.value).toBeNull();
    expect(picking(c)).toBe(false);
  });

  it("makes rooms of only the picked, from map or list, numbering a repeated name (bug: two rooms both \"House\")", async () => {
    const c = await atPick();
    await c.wrapper.get('[data-testid="cut-building-h2"]').trigger("click");
    await boxes(c)[1].setValue(true);
    await boxes(c)[0].setValue(true);
    await c.wrapper.get('[data-testid="cut-building-h1"]').trigger("click");
    expect(boxes(c).map((box) => box.element.checked)).toEqual([false, true, true]);
    expect(c.wrapper.text()).toContain("2 of 3 picked");
    await c.press("Make the battle map");
    expect(c.made()?.[0]).toMatchObject([{ rooms: [{ buildingId: "m", name: "Mill" }, { buildingId: "h2", name: "House 3" }] }]);
  });

  it.each(["Back", "Escape"])("%s goes back to framing with nothing made and nothing left picked", async (how) => {
    const c = await atPick();
    await boxes(c)[0].setValue(true);
    if (how === "Back") await c.press("Back");
    else await boxes(c)[0].trigger("keydown", { key: "Escape" });
    await flushPromises();
    expect(c.made()).toBeUndefined();
    expect(picking(c)).toBe(false);
    expect(c.cut.frame.value).not.toBeNull();
    await c.press("Cut it");
    expect(boxes(c)[0].element.checked).toBe(false);
  });

  const CHANGES: [string, (c: Card) => unknown][] = [
    ["the frame is moved", (c) => c.cut.moveBy(1, 0)],
    ["the map is drawn again", (c) => c.wrapper.setProps({ picture: 2 })],
    ["the tool is left", (c) => (c.cut.on.value = false)],
  ];

  it.each(CHANGES)("closes the step when %s (bug: buildings of one square cut as another)", async (_, change) => {
    const c = await atPick();
    await change(c);
    await flushPromises();
    expect(picking(c)).toBe(false);
    expect(c.made()).toBeUndefined();
  });

  const TOO_LATE: [string, (c: Card) => unknown][] = [
    ...CHANGES,
    ["the card is shut", (c) => c.wrapper.unmount()],
    ["the card is locked", (c) => c.wrapper.setProps({ disabled: true })],
  ];

  it.each(TOO_LATE)("ignores buildings that arrive after %s", async (_, change) => {
    let answer!: (buildings: PickBuilding[]) => void;
    const c = await card({ buildingsAt: () => new Promise((resolve) => (answer = resolve)) });
    await c.tap(10);
    await c.press("Cut it");
    await change(c);
    // No buildings would cut at once, the worst a late answer can do.
    answer([]);
    await flushPromises();
    expect(c.made()).toBeUndefined();
    // Nor is the frame taken off the map.
    expect(c.cut.frame.value).not.toBeNull();
  });

  it("reads once however often it is pressed while reading (bug: two places from two presses)", async () => {
    const answers: ((buildings: PickBuilding[]) => void)[] = [];
    const c = await card({ buildingsAt: () => new Promise((resolve) => answers.push(resolve)) });
    await c.tap(10);
    await c.key("Enter");
    await c.key("Enter");
    answers.forEach((answer) => answer([]));
    await flushPromises();
    expect(answers).toHaveLength(1);
    expect(c.made()).toHaveLength(1);
  });

  it("cuts nothing when the square could not be read, and can be asked again", async () => {
    let answer: PickBuilding[] | null = null;
    const c = await card({ buildingsAt: async () => answer });
    await c.tap(10);
    await c.press("Cut it");
    expect(c.made()).toBeUndefined();
    answer = [];
    await c.press("Cut it");
    expect(c.made()).toHaveLength(1);
  });

  it.each([
    ["this square", 10, 1],
    ["an earlier one", 500, 0],
  ])("behind the outlines draws a close-up of %s %i times over", async (_, cx, drawn) => {
    const drawImage = vi.fn();
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as never);
    const c = await atPick();
    drawImage.mockClear();
    await c.wrapper.setProps({ closeUp: { bitmap: {} as ImageBitmap, view: closeUpView({ cx, cy: 0, squares: 24 }) } });
    await flushPromises();
    expect(drawImage).toHaveBeenCalledTimes(drawn);
    context.mockRestore();
  });

  it("says how many rooms a waiting cut has, and nothing of rooms when it has none", async () => {
    const { wrapper } = await card();
    expect(wrapper.text()).not.toContain("room");
    await wrapper.setProps({ cuts: [{ id: "a", name: "Mill Lane", squares: 24, rooms: 2 }] });
    expect(wrapper.text()).toContain("120 ft, 2 rooms");
  });
});
