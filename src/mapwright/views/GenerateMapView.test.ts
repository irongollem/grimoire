import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive, ref, shallowRef, type Ref, type ShallowRef } from "vue";
import GenerateMapView from "@/mapwright/views/GenerateMapView.vue";

const env = vi.hoisted(() => ({
  place: {} as Record<string, unknown>,
  replies: [] as ((r: unknown) => void)[],
  replace: vi.fn(),
  keep: vi.fn(async () => true),
  leave: [] as ((to: unknown) => Promise<boolean>)[],
  confirm: vi.fn(async () => false),
  jobs: [] as { recipe: Record<string, unknown>; options: Record<string, unknown> }[],
  refetch: vi.fn(async () => {}),
  places: [] as Record<string, unknown>[],
  campaign: null as Record<string, unknown> | null,
  keeping: null as null | { value: boolean },
  changed: null as null | { value: string | null },
  discard: vi.fn(async () => false),
  placeRef: null as null | { value: unknown },
  route: null as null | { params: { id: string } },
  above: null as unknown,
  abovePending: false,
  handoff: null as null | ShallowRef<unknown>,
  handoffPending: null as null | Ref<boolean>,
}));

vi.mock("@/mapwright/composables/useTownHandoff", () => ({
  useTownHandoff: () => ({
    handoff: (env.handoff = shallowRef(env.above)),
    pending: (env.handoffPending = ref(env.abovePending)),
    error: ref(null),
  }),
}));

vi.mock("vue-router", () => ({
  useRoute: () => (env.route = reactive({ params: { id: "p" } })),
  useRouter: () => ({ replace: env.replace }),
  onBeforeRouteLeave: (guard: (to: unknown) => Promise<boolean>) => env.leave.push(guard),
  onBeforeRouteUpdate: vi.fn(),
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/composables/locations/useLocations", async (importOriginal) => ({
  getPinnableDescendants: (await importOriginal<typeof import("@/composables/locations/useLocations")>()).getPinnableDescendants,
  useLocation: () => ({ data: (env.placeRef = ref(env.place)), isPending: ref(false), refetch: env.refetch }),
  useAllLocations: () => ({ data: ref(env.places), isPending: ref(false) }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: env.campaign }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useCampaignById: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
// The paint finish has its own tests; here it only needs to answer the session.
vi.mock("@/mapwright/components/PaintFinish.vue", () => ({
  default: { render: () => null, methods: { leaveQuestion: () => null } },
}));
vi.mock("@/mapwright/composables/useKeepMap", () => ({
  useKeepMap: () => ({
    keeping: (env.keeping = ref(false)),
    changed: (env.changed = ref<string | null>(null)),
    keep: env.keep,
    discard: env.discard,
  }),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    render: (job: (typeof env.jobs)[number]) => (env.jobs.push(job), new Promise((resolve) => env.replies.push(resolve))),
    dispose: vi.fn(),
  }),
}));

const town = {
  id: "p",
  name: "Ashby",
  location_type: "town",
  parent_id: null,
  campaign_id: null,
  is_battle_map: false,
  map_layer_url: null,
  source_map_id: null,
  plan_size: null,
  map_url: null,
  map_scale: null,
  map_recipe: null,
  map_pins: [],
};

const screen = () => mount(GenerateMapView, { global: { stubs: { BannerLoader: true } } });
const button = (wrapper: ReturnType<typeof screen>, label: string) =>
  wrapper.findAll("button").find((b) => b.text() === label)!;

async function land() {
  env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: {}, band: "town", souls: 2800 });
  await flushPromises();
}

const VIEW = { cx: 0, cy: 0, width: 800 };
const paintButton = (wrapper: ReturnType<typeof screen>) => button(wrapper, "Paint");

async function landWithView() {
  env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: VIEW, band: "town", souls: 2800 });
  await flushPromises();
}

/** A screen with its first picture in and the brush out. */
async function painting() {
  const wrapper = screen();
  await flushPromises();
  await landWithView();
  await paintButton(wrapper).trigger("click");
  return wrapper;
}

/** A drag across the middle of the picture, 400 CSS px of it showing 800 m. */
async function drag(wrapper: ReturnType<typeof screen>) {
  wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
  const pane = wrapper.get('[data-testid="brush-layer"]').element;
  for (const [type, x] of [["pointerdown", 100], ["pointermove", 300], ["pointerup", 300]] as const) {
    pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: 141.375, bubbles: true }));
  }
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  env.place = { ...town };
  env.replies.length = 0;
  env.leave.length = 0;
  env.replace.mockClear();
  env.keep.mockClear();
  env.confirm.mockClear();
  env.jobs.length = 0;
  env.places = [];
  env.campaign = null;
  env.refetch.mockClear();
  env.discard.mockClear();
  env.above = null;
  env.abovePending = false;
});

const saved = {
  maker: "town",
  hand: "monk",
  paint: "flat",
  mood: { light: "dusk", season: "autumn", water: "lava" },
  town: { seed: 77, population: 420, sprawl: 0.8, fortification: 0.1, greenery: 0.9, order: null, strokes: [], pins: [], locks: [] },
};

describe("GenerateMapView", () => {

  it("lets nothing be changed or kept before the first picture lands", async () => {
    const wrapper = screen();
    await flushPromises();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
    expect(button(wrapper, "Reroll").attributes("disabled")).toBeDefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeDefined();
    await land();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeUndefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeUndefined();
    // The band only: a second count beside the slider's own would disagree with it by a few souls.
    expect(wrapper.find("header p.italic").text()).toBe("Town");
  });

  it("goes back to the place after keeping, without the unsaved guard asking", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Reroll").trigger("click");
    await land();
    expect(await env.leave[0]({})).toBe(false);
    env.confirm.mockClear();
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(env.replace).toHaveBeenCalledWith("/locations?at=p");
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("stays on the screen when keeping fails", async () => {
    env.keep.mockResolvedValueOnce(false);
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(env.replace).not.toHaveBeenCalled();
  });

  it("draws nothing for a battle map reached by a deep link", async () => {
    env.place = { ...town, is_battle_map: true };
    const wrapper = screen();
    await flushPromises();
    expect(wrapper.text()).toContain("No rolled map for this place");
    expect(env.replies).toHaveLength(0);
  });

  it("reopens a saved map as saved, with its unit, and carries pins from the view it was drawn with", async () => {
    env.place = { ...town, map_url: "old", map_recipe: { ...saved, keptView: { cx: 1, cy: 2, width: 650 } }, map_scale: { unit: "km", distance: 1, a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } };
    const wrapper = screen();
    await flushPromises();
    expect(env.jobs[0].recipe).toMatchObject({ seed: 77, population: 420, sprawl: 0.8 });
    expect(env.jobs[0].options).toMatchObject({ hand: "monk", paint: "flat", mood: { light: "dusk", season: "autumn", water: "lava" }, units: "metres" });
    env.replies[0]({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: { cx: 5, cy: 6, width: 700 }, band: "village" });
    await flushPromises();
    await button(wrapper, "Keep this map").trigger("click");
    expect(env.keep).toHaveBeenCalledWith(
      expect.objectContaining({ oldView: { cx: 1, cy: 2, width: 650 }, unit: "km", place: expect.objectContaining({ map_url: "old" }) }),
    );
  });

  it("keeps what the DM is trying when the place is read again", async () => {
    screen();
    await flushPromises();
    await land();
    env.placeRef!.value = { ...town, name: "Ashby", notes: "edited elsewhere" };
    await flushPromises();
    expect(env.jobs).toHaveLength(1);
  });

  it("will not keep while a newer drawing is on its way (bug: the saved map is not the one on screen)", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Reroll").trigger("click");
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
    await land();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeUndefined();
  });

  it("leaves the controls on when a drawing fails, so the DM can change their way out", async () => {
    const wrapper = screen();
    await flushPromises();
    env.replies[0]({ view: {} });
    await flushPromises();
    expect(wrapper.text()).toContain("could not be drawn");
    expect(button(wrapper, "Reroll").attributes("disabled")).toBeUndefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeUndefined();
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
  });

  it("locks the controls while keeping, and asks the keeper before leaving", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    env.keeping!.value = true;
    await flushPromises();
    expect(button(wrapper, "Reroll").attributes("disabled")).toBeDefined();
    expect(wrapper.find('input[type="range"]').attributes("disabled")).toBeDefined();
    await env.leave[0]({});
    expect(env.discard).toHaveBeenCalled();
  });

  it("says the place changed elsewhere and loads it again on request", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    env.changed!.value = "This place's picture was changed elsewhere.";
    await flushPromises();
    expect(wrapper.text()).toContain("This place's picture was changed elsewhere.");
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
    await button(wrapper, "Load the place again").trigger("click");
    await flushPromises();
    expect(env.refetch).toHaveBeenCalled();
    expect(env.jobs).toHaveLength(2);
    expect(wrapper.text()).not.toContain("changed elsewhere");
  });

  it("says how many the ground holds when the slider asks for more, and not while a drawing is on its way", async () => {
    env.place = { ...town, location_type: "city" };
    const wrapper = screen();
    await flushPromises();
    await land();
    expect(wrapper.text()).toContain("This ground holds about 2,800 souls.");
    await button(wrapper, "Reroll").trigger("click");
    expect(wrapper.text()).not.toContain("This ground holds");
    env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: {}, band: "city", souls: 11_900 });
    await flushPromises();
    expect(wrapper.text()).not.toContain("This ground holds");
  });

  it("asks before turning into a land map only when something is unkept", async () => {
    // Bug: a painted town lost to a tap on Land map.
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Land map").trigger("click");
    await flushPromises();
    expect(env.confirm).not.toHaveBeenCalled();
    expect(wrapper.emitted("maker")).toEqual([["land"]]);
    await button(wrapper, "Reroll").trigger("click");
    await land();
    await button(wrapper, "Land map").trigger("click");
    await flushPromises();
    expect(env.confirm).toHaveBeenCalled();
    expect(wrapper.emitted("maker")).toHaveLength(1);
  });

  // Rolling is free: the screen says Roll, never Generate, and does not bring up AI at all.
  it("never says Generate or AI", async () => {
    const wrapper = screen();
    await flushPromises();
    await land();
    expect(wrapper.text()).not.toMatch(/generat|\bAI\b/i);
  });

  it("keeps the recipe with the stroke that was painted", async () => {
    const wrapper = await painting();
    await drag(wrapper);
    await landWithView();
    await button(wrapper, "Keep this map").trigger("click");
    const [asked] = env.keep.mock.calls[0] as unknown as [{ draw: () => Promise<unknown> }];
    void asked.draw().catch(() => {});
    expect(env.jobs.at(-1)!.recipe.strokes).toMatchObject([{ kind: "water", paths: [[[-200, 0], [200, 0]]] }]);
  });

  it("asks before leaving a painted map, and not once the stroke is undone", async () => {
    const wrapper = await painting();
    expect(await env.leave[0]({})).toBe(true);
    await drag(wrapper);
    await landWithView();
    expect(await env.leave[0]({})).toBe(false);
    await button(wrapper, "Undo").trigger("click");
    await landWithView();
    env.confirm.mockClear();
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  /** What the screen would keep, as the draw job's recipe and options. */
  const lastJob = () => env.jobs.at(-1)! as unknown as { recipe: { strokes: { kind: string }[] }; options: { scars?: { kind: string }[] } };
  const paintedKinds = () => [lastJob().recipe.strokes.map((s) => s.kind), (lastJob().options.scars ?? []).map((s) => s.kind)];

  async function press(wrapper: ReturnType<typeof screen>, label: string) {
    await button(wrapper, label).trigger("click");
    await landWithView();
  }

  it("undoes a harm and then the lake under it, each from its own list (bug: a scar written among the strokes, or a lake lost on Undo)", async () => {
    const wrapper = await painting();
    await drag(wrapper);
    await landWithView();
    await press(wrapper, "Burned");
    await drag(wrapper);
    await landWithView();
    expect(paintedKinds()).toEqual([["water"], ["burned"]]);
    await press(wrapper, "Undo");
    expect(paintedKinds()).toEqual([["water"], []]);
    await press(wrapper, "Undo");
    expect(paintedKinds()).toEqual([[], []]);
  });

  it("deletes the harm just painted (bug: Delete reaches only the ground)", async () => {
    const wrapper = await painting();
    await press(wrapper, "Flooded");
    await drag(wrapper);
    await landWithView();
    expect(paintedKinds()).toEqual([[], ["flooded"]]);
    await press(wrapper, "Delete");
    expect(paintedKinds()).toEqual([[], []]);
  });

  it("has nothing unkept once a harm is painted and undone (bug: an empty list of harms read as a change)", async () => {
    const wrapper = await painting();
    await press(wrapper, "Burned");
    await drag(wrapper);
    await landWithView();
    expect(await env.leave[0]({})).toBe(false);
    await press(wrapper, "Undo");
    env.confirm.mockClear();
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("has nothing unkept once a kept harm is deleted and brought back (bug: the same map read as changed because the field moved)", async () => {
    env.place = { ...town, map_recipe: { ...saved, scars: [{ id: "s", kind: "burned", radius: 40, paths: [[[-200, 0], [200, 0]]] }] } };
    const wrapper = await painting();
    // A tap on the kept harm picks it.
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="brush-layer"]').element;
    for (const type of ["pointerdown", "pointerup"]) {
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: 200, clientY: 141.375, bubbles: true }));
    }
    await flushPromises();
    await press(wrapper, "Delete");
    expect(await env.leave[0]({})).toBe(false);
    await press(wrapper, "Undo");
    expect(await env.leave[0]({})).toBe(true);
  });

  it("offers no undo of strokes from before the place was loaded again", async () => {
    const wrapper = await painting();
    await drag(wrapper);
    await landWithView();
    env.changed!.value = "This place's picture was changed elsewhere.";
    await flushPromises();
    await button(wrapper, "Load the place again").trigger("click");
    await flushPromises();
    await landWithView();
    expect(button(wrapper, "Undo").attributes("disabled")).toBeDefined();
  });

  it("puts the brush away when the route moves to another place", async () => {
    const wrapper = await painting();
    env.route!.params.id = "q";
    env.placeRef!.value = { ...town, id: "q" };
    await flushPromises();
    await landWithView();
    expect(paintButton(wrapper).attributes("aria-pressed")).toBe("false");
    expect(wrapper.get('[data-testid="brush-layer"]').attributes("style")).toContain("pointer-events: none");
  });

  it("says Roll and never Generate on any brush control", async () => {
    const wrapper = await painting();
    expect(wrapper.text()).not.toMatch(/generat/i);
  });

  it("opens a place whose parents loop, and ignores a climate that belongs to another campaign", async () => {
    env.places = [
      { id: "a", parent_id: "b", location_type: "region", climate: null, terrain: null },
      { id: "b", parent_id: "a", location_type: "region", climate: null, terrain: null },
    ];
    env.place = { ...town, parent_id: "a", campaign_id: "theirs" };
    screen();
    await flushPromises();
    const temperate = env.jobs[0].recipe;
    env.jobs.length = 0;
    env.campaign = { id: "mine", climate: "arid" };
    screen();
    await flushPromises();
    expect(env.jobs[0].recipe).toEqual(temperate);
  });

  const inn = { id: "inn", name: "The Gull", location_type: "inn", image_url: null, parent_id: "p" };
  const mill = { child_location_id: "mill", child_name: "Mill", child_type: "other", child_image_url: null, x: 0.75, y: 0.5, visible_to_players: true };

  /** A pointer on the marks pane at `x` CSS px; 400 of them show 800 m round the middle. */
  async function mark(wrapper: ReturnType<typeof screen>, ...xs: number[]) {
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="marks-layer"]').element;
    const send = (type: string, x: number) =>
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: 141.375, bubbles: true }));
    send("pointerdown", xs[0]);
    xs.slice(1).forEach((x) => send("pointermove", x));
    send("pointerup", xs.at(-1)!);
    await flushPromises();
  }

  it("draws the town round a place put on the map, and keeps it with the place's children", async () => {
    env.places = [inn, { ...inn, id: "other", name: "Elsewhere", parent_id: "q" }];
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Places").trigger("click");
    expect(wrapper.text()).not.toContain("Elsewhere");
    await button(wrapper, "The Gull").trigger("click");
    await mark(wrapper, 300);
    expect(env.jobs.at(-1)!.recipe.pins).toMatchObject([{ kind: "place", x: 200, y: 0, locationId: "inn" }]);
    await landWithView();
    await button(wrapper, "Keep this map").trigger("click");
    expect(env.keep).toHaveBeenCalledWith(expect.objectContaining({ places: [expect.objectContaining({ id: "inn" })] }));
    // Bug: a place the party has not been shown, named on the picture they see.
    expect(env.jobs.at(-1)!.options.unlettered).toEqual(["The Gull"]);
  });

  it("asks before leaving once an Atlas pin is taken off, and keeps it off", async () => {
    // Bug: the removal not counted as a change, so it is silently lost.
    env.place = { ...town, map_pins: [mill] };
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Places").trigger("click");
    await mark(wrapper, 300);
    await button(wrapper, "Take off").trigger("click");
    await flushPromises();
    await landWithView();
    expect(await env.leave[0]({})).toBe(false);
    await button(wrapper, "Keep this map").trigger("click");
    expect(env.keep).toHaveBeenCalledWith(expect.objectContaining({ removed: new Set(["mill"]) }));
  });

  const pinnedAt = (x: number) => ({ ...saved, town: { ...saved.town, pins: [{ id: "a", kind: "place", x, y: 0, locationId: "mill" }] } });

  it("draws round a pin where the Atlas has since dragged it", async () => {
    // Bug: a reopened map built round where the pin used to be.
    const pinned = { ...pinnedAt(-100), keptView: VIEW };
    env.place = { ...town, map_url: "old", map_recipe: pinned, map_pins: [mill] };
    screen();
    await flushPromises();
    await landWithView();
    expect(env.jobs.at(-1)!.recipe.pins).toMatchObject([{ id: "a", x: 200, y: 0 }]);
  });

  it("never moves a pin because today's generator frames the sheet differently", async () => {
    // Bug: the Atlas fraction read through a new frame, sliding every pin in metres and asking to save it.
    env.place = { ...town, map_url: "old", map_recipe: { ...pinnedAt(200), keptView: VIEW }, map_pins: [mill] };
    const wrapper = screen();
    await flushPromises();
    env.replies.at(-1)!({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: { cx: 100, cy: 50, width: 1600 }, band: "town" });
    await flushPromises();
    for (const job of env.jobs) expect(job.recipe.pins).toMatchObject([{ x: 200, y: 0 }]);
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
    await button(wrapper, "Keep this map").trigger("click");
    expect(env.keep).toHaveBeenCalledWith(expect.objectContaining({ oldView: VIEW }));
  });

  it("leaves the recipe's pins be where it does not say what view it was kept with", async () => {
    env.place = { ...town, map_recipe: pinnedAt(200), map_pins: [] };
    screen();
    await flushPromises();
    expect(env.jobs[0].recipe.pins).toMatchObject([{ x: 200, y: 0 }]);
  });

  it("offers the places the Atlas would pin, and no rooms", async () => {
    env.places = [
      { ...inn, id: "cellar", name: "The Cellar", location_type: "room" },
      { ...inn, id: "ward", name: "Low Ward", location_type: "region" },
      { ...inn, id: "well", name: "Old Well", parent_id: "ward" },
    ];
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Places").trigger("click");
    expect(wrapper.text()).toContain("Old Well");
    expect(wrapper.text()).not.toContain("The Cellar");
  });

  it("offers a district's own places too, so one made inside it is found again (bug: its pin with no place)", async () => {
    env.places = [
      { ...inn, id: "ward", name: "Low Ward", location_type: "district" },
      { ...inn, id: "smithy", name: "Ward Smithy", location_type: "building", parent_id: "ward" },
    ];
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Places").trigger("click");
    expect(wrapper.text()).toContain("Low Ward");
    expect(wrapper.text()).toContain("Ward Smithy");
  });

  it("forgets what was taken off once the place is loaded again", async () => {
    env.place = { ...town, map_pins: [mill] };
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Places").trigger("click");
    await mark(wrapper, 300);
    await button(wrapper, "Take off").trigger("click");
    env.changed!.value = "This place was changed elsewhere.";
    await flushPromises();
    await button(wrapper, "Load the place again").trigger("click");
    await flushPromises();
    await landWithView();
    env.confirm.mockClear();
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("frames on the town again once the brush is put away", async () => {
    const wrapper = await painting();
    await drag(wrapper);
    await landWithView();
    const framing = () => (env.jobs.at(-1) as unknown as { view: unknown }).view;
    expect(framing()).toEqual(VIEW);
    await paintButton(wrapper).trigger("click");
    expect(framing()).toBeNull();
  });

  /** A ring drawn on the marks pane with the lock tool. */
  async function ringIt(wrapper: ReturnType<typeof screen>) {
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="marks-layer"]').element;
    for (const [type, x, y] of [["pointerdown", 100, 50], ["pointermove", 300, 50], ["pointermove", 300, 200], ["pointerup", 300, 200]] as const) {
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
    }
    await flushPromises();
  }
  const lockJobs = () => env.jobs.filter((job) => (job as unknown as { output: string }).output === "lock");

  it.each([
    ["is still on its way", undefined],
    ["failed", { view: {} }],
  ])("takes no lock while the newest drawing %s", async (_when, reply) => {
    // Bug: the lock holding the new seed's houses under the old picture.
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Lock").trigger("click");
    await button(wrapper, "Reroll").trigger("click");
    if (reply) env.replies.at(-1)!(reply);
    await flushPromises();
    await ringIt(wrapper);
    expect(lockJobs()).toHaveLength(0);
    expect(wrapper.text()).toContain("not drawn yet");
  });

  it("will not keep while a lock is still being taken", async () => {
    // Bug: the map saved without the lock the DM just drew.
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Lock").trigger("click");
    await ringIt(wrapper);
    expect(lockJobs()).toHaveLength(1);
    expect(button(wrapper, "Keep this map").attributes("disabled")).toBeDefined();
  });

  it("locks the ring drawn and keeps the lock in the recipe", async () => {
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Lock").trigger("click");
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="marks-layer"]').element;
    for (const [type, x, y] of [["pointerdown", 100, 50], ["pointermove", 300, 50], ["pointermove", 300, 200], ["pointerup", 300, 200]] as const) {
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
    }
    await flushPromises();
    const asked = env.jobs.at(-1) as unknown as { output: string; lock: { id: string; ring: [number, number][] } };
    expect(asked.output).toBe("lock");
    const lock = { ...asked.lock, roads: [], lots: [], buildings: [], landmarks: [], squares: [], trees: [0, 0, 1, 0, 2, 0], walls: [], names: {} };
    env.replies.at(-1)!({ lock });
    await flushPromises();
    expect(env.jobs.at(-1)!.recipe.locks).toEqual([lock]);
  });
});

describe("GenerateMapView: drawing by hand", () => {
  const drawDrag = async (wrapper: ReturnType<typeof screen>) => {
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="draw-layer"]').element;
    for (const [type, x] of [["pointerdown", 100], ["pointermove", 300], ["pointerup", 300]] as const) {
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: 141.375, bubbles: true }));
    }
    await flushPromises();
  };

  async function drawingScreen() {
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Draw").trigger("click");
    return wrapper;
  }

  it("puts a drawn road in the recipe, holds the frame, and lets it go with the tool", async () => {
    const wrapper = await drawingScreen();
    await drawDrag(wrapper);
    expect(env.jobs).toHaveLength(2);
    expect(env.jobs[1].recipe.drawn).toMatchObject({ roads: [{ class: "street", points: [[-200, 0], [200, 0]] }] });
    expect((env.jobs[1] as unknown as { view: unknown }).view).toEqual(VIEW);
    await landWithView();
    expect(wrapper.findAll("[data-drawn]")).toHaveLength(1);
    await button(wrapper, "Draw").trigger("click");
    expect((env.jobs[2] as unknown as { view: unknown }).view).toBeNull();
  });

  it("draws nothing once the tool is put away", async () => {
    const wrapper = await drawingScreen();
    await button(wrapper, "Draw").trigger("click");
    await drawDrag(wrapper);
    expect(env.jobs).toHaveLength(1);
  });

  it("refuses a bridge over dry ground, and takes it where the drawing says there is water", async () => {
    const wrapper = await drawingScreen();
    await button(wrapper, "Bridge").trigger("click");
    await drawDrag(wrapper);
    expect(env.jobs).toHaveLength(1);
    env.placeRef!.value = { ...town };
    await button(wrapper, "Reroll").trigger("click");
    env.replies.at(-1)?.({
      bitmap: { width: 4, height: 3, close: vi.fn() },
      view: VIEW,
      band: "town",
      souls: 2800,
      water: [[[[-20, -500], [20, -500], [20, 500], [-20, 500], [-20, -500]]]],
    });
    await flushPromises();
    await drawDrag(wrapper);
    expect(env.jobs.at(-1)!.recipe.drawn).toMatchObject({ bridges: [{ from: [-200, 0], to: [200, 0] }] });
  });

  it("says a bridge is stranded when a new picture has no water under it, and keeps it", async () => {
    const wet = [[[[-20, -500], [20, -500], [20, 500], [-20, 500], [-20, -500]]]];
    const landWith = async (water: unknown) => {
      env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: VIEW, band: "town", souls: 2800, water });
      await flushPromises();
    };
    const wrapper = screen();
    await flushPromises();
    await landWith(wet);
    await button(wrapper, "Draw").trigger("click");
    await button(wrapper, "Bridge").trigger("click");
    await drawDrag(wrapper);
    await landWith(wet);
    expect(wrapper.text()).not.toContain("no longer crosses water");
    await button(wrapper, "Reroll").trigger("click");
    await landWith([]);
    expect(wrapper.text()).toContain("A drawn bridge no longer crosses water.");
    expect(wrapper.findAll("[data-stranded]")).toHaveLength(1);
    expect(env.jobs.at(-1)!.recipe.drawn).toMatchObject({ bridges: [{}] });
  });

  it("starts the drawing afresh when the place is loaded again", async () => {
    const wrapper = await drawingScreen();
    await drawDrag(wrapper);
    await landWithView();
    expect(button(wrapper, "Undo").attributes("disabled")).toBeUndefined();
    env.changed!.value = "Changed elsewhere.";
    await flushPromises();
    await button(wrapper, "Load the place again").trigger("click");
    await flushPromises();
    await landWithView();
    expect(button(wrapper, "Undo").attributes("disabled")).toBeDefined();
  });

  it("asks before leaving with something drawn", async () => {
    const wrapper = await drawingScreen();
    await drawDrag(wrapper);
    await landWithView();
    expect(await env.leave[0]({})).toBe(false);
  });
});

describe("making a tapped building a place", () => {
  const house = { kind: "house", id: "b1", landmark: null, name: null, at: [0, 0], rings: [] };

  /** Places tool out, the canvas 400 px across 800 m, and a tap at its middle answered with `hit`. */
  async function tapped(hit: unknown) {
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    await button(wrapper, "Places").trigger("click");
    const svg = wrapper.get('[data-testid="marks-layer"]').element;
    for (const type of ["pointerdown", "pointerup"]) {
      svg.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: 200, clientY: 141.375, bubbles: true }));
    }
    env.replies.at(-1)?.({ view: VIEW, hit });
    await flushPromises();
    return wrapper;
  }

  it("opens the card for what stands there, and Keep carries the place it made", async () => {
    env.places = [];
    const wrapper = await tapped(house);
    expect(env.jobs.at(-1)).toMatchObject({ output: "hit", hit: { point: [0, 0] } });
    await button(wrapper, "Tavern").trigger("click");
    await button(wrapper, "Make it a place").trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("Make this a place");
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(env.keep).toHaveBeenLastCalledWith(
      expect.objectContaining({ made: [expect.objectContaining({ location_type: "tavern", parent_id: "p", target: house })] }),
    );
    // Bug: a new place's name left printed elsewhere on the picture, as it is not a child until Keep has written it.
    const [asked] = env.keep.mock.calls.at(-1) as unknown as [{ made: { name: string }[]; draw: () => Promise<unknown> }];
    void asked.draw().catch(() => {});
    expect(env.jobs.at(-1)!.options.unlettered).toEqual([asked.made[0].name]);
  });

  it("asks before leaving with a place made and not kept", async () => {
    // Bug: a house changes no recipe, so the screen would call itself clean and drop the place.
    env.places = [];
    const wrapper = await tapped(house);
    await button(wrapper, "Make it a place").trigger("click");
    await flushPromises();
    await env.leave.at(-1)?.({});
    expect(env.discard).toHaveBeenCalled();
  });

  it("opens no card on a building that is already a place (bug: one building made two places)", async () => {
    // Kept earlier: the inn's pin stands 200 m east of the tap, on the roof of what was tapped.
    env.places = [{ id: "inn", name: "The Gull", location_type: "inn", image_url: null, parent_id: "p" }];
    env.place = { ...town, map_pins: [{ child_location_id: "inn", child_name: "The Gull", child_type: "inn", child_image_url: null, x: 0.75, y: 0.5, visible_to_players: true }] };
    const roof = [[-250, -50], [250, -50], [250, 50], [-250, 50]];
    const wrapper = await tapped({ ...house, rings: [roof] });
    expect(env.jobs.at(-1)).toMatchObject({ output: "hit" });
    expect(wrapper.text()).not.toContain("Make this a place");
  });

  it("shows no card on bare ground, and drops an open one with the tool", async () => {
    const bare = await tapped(null);
    expect(bare.text()).not.toContain("Make this a place");
    const open = await tapped(house);
    await button(open, "Places").trigger("click");
    await button(open, "Places").trigger("click");
    expect(open.text()).not.toContain("Make this a place");
  });
});

describe("GenerateMapView's year", () => {
  const year = (wrapper: ReturnType<typeof screen>) => wrapper.findAll('input[type="range"]')[1];
  async function lookingBack() {
    env.campaign = { id: "c", current_year: 1492, climate: "temperate" };
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    lookAt(wrapper, 1360);
    await flushPromises();
    env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: VIEW, band: "village", souls: 960 });
    await flushPromises();
    return wrapper;
  }
  const lookAt = (wrapper: ReturnType<typeof screen>, at: number) =>
    wrapper.getComponent({ name: "MapYearControls" }).vm.$emit("year", at, "final");
  const population = () => env.jobs.at(-1)?.recipe.population as number;

  it("draws the smaller town of an earlier year and keeps today's (bug: the picture unchanged, or the past written)", async () => {
    const wrapper = await lookingBack();
    expect(population()).toBeLessThan(2800);
    expect(wrapper.text()).not.toContain("This ground holds");
    env.keep.mockImplementationOnce(async (...args: unknown[]) => {
      void (args[0] as { draw: () => Promise<unknown> }).draw();
      return false;
    });
    await button(wrapper, "Keep this map").trigger("click");
    await flushPromises();
    expect(population()).toBe(2800);
    expect(year(wrapper).exists()).toBe(true);
  });

  it("brings today back when a tool is taken up (bug: marks aimed at a town that is not the one edited)", async () => {
    const wrapper = await lookingBack();
    await paintButton(wrapper).trigger("click");
    await flushPromises();
    expect(population()).toBe(2800);
    expect(wrapper.text()).not.toContain("Back to today");
  });

  it("puts the tool away when the year is dragged (bug: painting on a town of another year)", async () => {
    env.campaign = { id: "c", current_year: 1492, climate: "temperate" };
    const wrapper = await painting();
    lookAt(wrapper, 1360);
    await flushPromises();
    expect(wrapper.find('[data-testid="brush-layer"]').exists() && paintButton(wrapper).attributes("aria-pressed") === "true").toBe(false);
    expect(population()).toBeLessThan(2800);
  });

  it("brings today back when the Population slider moves", async () => {
    const wrapper = await lookingBack();
    wrapper.getComponent({ name: "GenerateMapPanel" }).vm.$emit("change", { population: 5000 }, "final");
    await flushPromises();
    expect(population()).toBe(5000);
  });

  it("brings today back on a reroll", async () => {
    const wrapper = await lookingBack();
    await button(wrapper, "Reroll").trigger("click");
    await flushPromises();
    expect(population()).toBe(2800);
  });

  const above = { site: { roads: [{ bearing: 0 }] }, land: { form: "hills" }, greenery: 0.3, host: "Oakmere", seed: 4242 };

  it("waits for the land before a first roll, which takes its ground and seed (bug: rolled before the land answered)", async () => {
    env.abovePending = true;
    const wrapper = screen();
    await flushPromises();
    expect(env.jobs).toHaveLength(0);
    env.handoff!.value = above;
    env.handoffPending!.value = false;
    await flushPromises();
    expect(env.jobs).toHaveLength(1);
    expect(env.jobs[0].recipe).toMatchObject({ seed: 4242, greenery: 0.3, site: above.site, land: above.land });
    expect(wrapper.text()).toContain("Shaped by Oakmere");
    await land();
    // Untouched is not unsaved work.
    expect(await env.leave[0]({})).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
  });

  it("cuts a town loose from its land and follows it again (bug: the control changes only the line)", async () => {
    env.above = above;
    const wrapper = screen();
    await flushPromises();
    await land();
    await button(wrapper, "Cut loose from Oakmere").trigger("click");
    await flushPromises();
    expect(env.jobs.at(-1)!.recipe.site).toEqual({ name: "Ashby" });
    await land();
    await button(wrapper, "Follow Oakmere again").trigger("click");
    await flushPromises();
    expect(env.jobs.at(-1)!.recipe.site).toEqual({ ...above.site, name: "Ashby" });
  });

  it("offers starting points only to a town that is not following its land", async () => {
    env.above = above;
    const wrapper = screen();
    await flushPromises();
    await land();
    expect(wrapper.text()).not.toContain("Start from");
    await button(wrapper, "Cut loose from Oakmere").trigger("click");
    await flushPromises();
    await land();
    expect(wrapper.text()).toContain("Start from");
  });

  it("keeps a kept town's own seed and says when the land under it changed", async () => {
    env.above = above;
    env.place = { ...town, map_url: "old", map_recipe: saved };
    const wrapper = screen();
    await flushPromises();
    expect(env.jobs[0].recipe).toMatchObject({ seed: 77, greenery: 0.9, site: above.site });
    await land();
    expect(wrapper.text()).toContain("map has changed here");
  });

  /** Frames a square with a tap at `x` CSS px on the cut pane, and answers what the card then asks the worker. */
  async function frame(wrapper: ReturnType<typeof screen>, x: number) {
    wrapper.get("canvas").element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 282.75 }) as DOMRect;
    const pane = wrapper.get('[data-testid="cut-layer"]').element;
    for (const type of ["pointerdown", "pointerup"]) {
      pane.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: 141.375, bubbles: true }));
    }
    await flushPromises();
    for (const [at, job] of env.jobs.entries()) {
      const { output } = job as unknown as { output: string };
      if (output === "cut") env.replies[at]({ cutting: { anchors: ["Eel Lane"], cut: { size: 24 } } });
      if (output === "hit") env.replies[at]({ hit: null });
    }
    await flushPromises();
  }

  /** Presses "Cut it" and answers the read of the square's buildings. */
  async function cutIt(wrapper: ReturnType<typeof screen>, buildings: unknown[] = []) {
    await button(wrapper, "Cut it").trigger("click");
    env.replies.at(-1)!({ cutting: { cut: { size: 24, buildings } } });
    await flushPromises();
  }

  it("frames a cut inside the place its spot belongs to, and keeps it as a made place with its ground", async () => {
    // Bug: the tool not wired to the map, or the cut never reaching Keep.
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Cut").trigger("click");
    await frame(wrapper, 300);
    expect(wrapper.text()).toContain("It goes inside Ashby.");
    await cutIt(wrapper, [{ id: "mill", name: "Mill", rings: [[[1, 1], [4, 1], [4, 4], [1, 4]]] }]);
    await wrapper.get('[data-testid="cut-building-mill"]').trigger("click");
    await button(wrapper, "Make the battle map").trigger("click");
    await flushPromises();
    await landWithView();
    expect(wrapper.text()).toContain("1 room");
    expect(env.jobs.some((job) => (job.recipe.pins as { kind: string }[]).some((pin) => pin.kind === "cut"))).toBe(true);
    expect(await env.leave[0]({})).toBe(false);
    await button(wrapper, "Keep this map").trigger("click");
    const [asked] = env.keep.mock.calls[0] as unknown as [{ made: unknown[]; cut: (f: unknown) => Promise<unknown> }];
    expect(asked.made).toMatchObject([
      { parent_id: "p", name: expect.stringContaining("Eel Lane"), cut: { squares: 24, rooms: [{ buildingId: "mill", name: "Mill" }] }, target: { kind: "cut", at: [200, 0] } },
    ]);
    const ground = asked.cut({ cx: 200, cy: 0, squares: 24 });
    env.replies.at(-1)!({ cutting: { cut: { size: 24 } } });
    expect(await ground).toEqual({ size: 24 });
  });

  it("leaves the map alone once the cut tool is put away, and lets a waiting cut be removed", async () => {
    const wrapper = screen();
    await flushPromises();
    await landWithView();
    await button(wrapper, "Cut").trigger("click");
    await frame(wrapper, 300);
    await cutIt(wrapper);
    await landWithView();
    await button(wrapper, "Remove").trigger("click");
    await flushPromises();
    await landWithView();
    expect(wrapper.text()).not.toContain("Waiting for Keep");
    await button(wrapper, "Cut").trigger("click");
    expect(wrapper.get('[data-testid="cut-layer"]').attributes("style")).toContain("pointer-events: none");
  });
});
