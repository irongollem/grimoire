import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive, ref } from "vue";
import LandMapView from "@/mapwright/views/LandMapView.vue";

interface Job {
  recipe: { growth: number; landmass: number; broken: number; climate: { north: number; south: number } };
  options: { units: string; zoning: string };
  output: string;
}
const env = vi.hoisted(() => ({
  place: {} as Record<string, unknown>,
  campaign: null as Record<string, unknown> | null,
  jobs: [] as Job[],
  replies: [] as ((r: unknown) => void)[],
  keep: vi.fn(async () => true),
  confirm: vi.fn(async () => false),
  placesPending: null as unknown as { value: boolean },
  children: [] as { id: string; name: string; location_type: string; parent_id: string }[],
  leave: [] as ((to: unknown) => Promise<boolean>)[],
}));

vi.mock("vue-router", () => ({
  useRoute: () => reactive({ params: { id: "p" } }),
  useRouter: () => ({ replace: vi.fn() }),
  onBeforeRouteLeave: (guard: (to: unknown) => Promise<boolean>) => env.leave.push(guard),
  onBeforeRouteUpdate: vi.fn(),
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/composables/locations/useLocations", () => ({
  getPinnableDescendants: (id: string) => (id === "p" ? env.children : []),
  useLocation: () => ({ data: ref(env.place), isPending: ref(false), refetch: vi.fn() }),
  useAllLocations: () => ({ data: ref(env.children), isPending: env.placesPending }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: env.campaign }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useCampaignById: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
// The paint finish has its own tests; here it only needs to answer the session.
vi.mock("@/mapwright/components/PaintFinish.vue", () => ({
  default: { render: () => null, methods: { leaveQuestion: () => null } },
}));
vi.mock("@/mapwright/composables/useKeepMap", () => ({
  useKeepMap: () => ({ keeping: ref(false), changed: ref<string | null>(null), keep: env.keep, discard: vi.fn(async () => false) }),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    renderLand: (job: Job) => (env.jobs.push(job), new Promise((resolve) => env.replies.push(resolve))),
    dispose: vi.fn(),
  }),
}));

const realm = {
  id: "p",
  name: "Orrin",
  location_type: "country",
  parent_id: null,
  campaign_id: null,
  era_start: 500,
  is_battle_map: false,
  map_layer_url: null,
  source_map_id: null,
  plan_size: null,
  map_url: null,
  map_scale: null,
  map_recipe: null,
  map_pins: [],
};

async function answer() {
  env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: { cx: 0, cy: 0, width: 640_000 } });
  await flushPromises();
}

async function screen() {
  const wrapper = mount(LandMapView, { global: { stubs: { BannerLoader: true } } });
  await flushPromises();
  await answer();
  const button = (label: string) => wrapper.findAll("button").find((b) => b.text() === label)!;
  const has = (label: string) => wrapper.findAll("button").some((b) => b.text() === label);
  const slider = (label: string) => {
    const id = wrapper.findAll("label").find((l) => l.text() === label)!.attributes("for")!;
    return wrapper.get(`[id="${id}"]`);
  };
  const lookBack = async (year: number) => {
    await slider("Year").setValue(String(year));
    await answer();
  };
  const press = async (label: string) => {
    await button(label).trigger("click");
    await answer();
  };
  const growth = () => env.jobs.at(-1)!.recipe.growth;
  return { wrapper, button, has, slider, lookBack, press, growth };
}

/** The job of the picture Keep would upload. */
async function keptJob() {
  const [asked] = env.keep.mock.calls.at(-1) as unknown as [{ draw: () => Promise<unknown>; unit: string }];
  void asked.draw().catch(() => {});
  return { job: env.jobs.at(-1)!, asked };
}

beforeEach(() => {
  setActivePinia(createPinia());
  env.placesPending = ref(false);
  env.children = [];
  env.place = { ...realm };
  env.campaign = { id: "mine", current_year: 1500, climate: "polar" };
  env.jobs.length = 0;
  env.replies.length = 0;
  env.leave.length = 0;
  env.keep.mockClear();
  env.confirm.mockClear();
});

describe("LandMapView", () => {
  it("opens a land of the place's climate, fully grown, with no tool it has nothing behind", async () => {
    // Bug: a polar realm drawn temperate, Draw offered on a land, or the Lock left off it.
    const { has, growth } = await screen();
    expect(env.jobs[0].recipe.climate).toEqual({ north: 0.07, south: 0.47 });
    expect(growth()).toBe(1);
    expect([has("Paint"), has("Places"), has("Lock"), has("Draw")]).toEqual([true, true, true, false]);
  });

  it("waits for the places before first rolling, as the climate is inherited from them", async () => {
    // Bug: a land rolled in the campaign's climate while the realm above it names another.
    env.placesPending = ref(true);
    mount(LandMapView, { global: { stubs: { BannerLoader: true } } });
    await flushPromises();
    expect(env.jobs).toHaveLength(0);
    env.placesPending.value = false;
    await flushPromises();
    expect(env.jobs).toHaveLength(1);
  });

  it("letters no child place on the land it draws (bug: a hidden place named on the players' picture)", async () => {
    env.children = [{ id: "c", name: "Ashford", location_type: "town", parent_id: "p" }];
    await screen();
    expect((env.jobs.at(-1)!.options as unknown as { unlettered: string[] }).unlettered).toEqual(["Ashford"]);
  });

  it("never tells a land DM to tap a building, which a land has none of", async () => {
    const { wrapper, press } = await screen();
    await press("Places");
    expect(wrapper.text()).toContain("Add one in the Atlas");
    expect(wrapper.text()).not.toMatch(/tap a building/i);
  });

  it("puts the tool down on looking back", async () => {
    // Bug: a brush left out over a land of long ago, painting on today's while the old one shows.
    const { button, press, lookBack } = await screen();
    await press("Paint");
    await lookBack(750);
    expect(button("Paint").attributes("aria-pressed")).toBe("false");
  });

  it.each([
    [500, "was newly settled"],
    [501, "1 year after"],
  ])("words the year %i", async (year, said) => {
    // Bug: "0 years after the founding", or "1 years".
    const { wrapper, lookBack } = await screen();
    await lookBack(year);
    expect(wrapper.text()).toContain(said);
  });

  it("counts the slider's end as today, and has no Year control for a land founded today", async () => {
    // Bug: "Looking back" over today's own year, or a slider with nothing to choose.
    const { wrapper, lookBack, slider } = await screen();
    await lookBack(750);
    await lookBack(1500);
    expect(wrapper.text()).not.toContain("Looking back");
    env.place = { ...realm, era_start: 1500 };
    const again = await screen();
    expect(again.wrapper.findAll("label").map((l) => l.text())).not.toContain("Year");
    expect(slider("Year").attributes("disabled")).toBeUndefined();
  });

  it("drops a pin the Atlas has since taken off a kept land, and hands Keep the view it was kept with", async () => {
    // Bug: a removed place coming back with the next Keep, or pins read through the wrong framing.
    const keptView = { cx: 0, cy: 0, width: 640_000 };
    env.place = {
      ...realm,
      map_url: "kept",
      map_recipe: { maker: "land", keptView, land: { seed: 7, strokes: [], pins: [{ id: "n", kind: "city", x: 0, y: 0, locationId: "c" }] } },
    };
    const { press } = await screen();
    expect((env.jobs[0].recipe as unknown as { pins: unknown[] }).pins).toEqual([]);
    await press("Keep this map");
    expect((env.keep.mock.calls[0] as unknown as [{ oldView: unknown }])[0].oldView).toEqual(keptView);
  });

  it("looks back to a year and says it keeps nothing of it, and Keep still keeps today", async () => {
    // Bug: a kept map missing all that was founded after the year on the slider.
    const { wrapper, lookBack, press, growth } = await screen();
    await lookBack(750);
    // Founded in 500, today 1500: the year 750 is a quarter of the way.
    expect(growth()).toBe(0.25);
    expect(wrapper.text()).toContain("250 years after the founding");
    expect(wrapper.text()).toContain("Looking back changes nothing you keep.");
    expect(await env.leave[0]({})).toBe(true);
    await press("Keep this map");
    expect((await keptJob()).job.recipe.growth).toBe(1);
  });

  it.each(["Back to today", "Reroll", "Paint", "Places"])("is on today again after %s", async (label) => {
    // Bug: a tool or a roll working on a land of long ago, with the slider still saying so.
    const { wrapper, lookBack, press, growth } = await screen();
    await lookBack(750);
    await press(label);
    expect(growth()).toBe(1);
    expect(wrapper.text()).not.toContain("Looking back");
  });

  it("is on today again after a change to the land", async () => {
    // Bug: a slider drawing the new land at the old year.
    const { wrapper, lookBack, slider, growth } = await screen();
    await lookBack(750);
    await slider("Land mass").setValue("80");
    await answer();
    expect(env.jobs.at(-1)!.recipe.landmass).toBe(0.8);
    expect(growth()).toBe(1);
    expect(wrapper.text()).not.toContain("Looking back");
  });

  it("has no Year control when the calendar has no current year", async () => {
    // Bug: a slider over years that do not exist.
    env.campaign = { id: "mine", current_year: null, climate: "temperate" };
    const { wrapper } = await screen();
    expect(wrapper.findAll("label").map((l) => l.text())).not.toContain("Year");
  });

  it("replays a thousand years at the calendar's first year, in years ago (bug: no Year slider for most campaigns)", async () => {
    env.campaign = { id: "mine", current_year: 1, climate: "temperate" };
    env.place = { ...realm, era_start: null };
    const { wrapper, lookBack, growth } = await screen();
    await lookBack(-399);
    expect(growth()).toBe(0.6);
    expect(wrapper.text()).toContain("400 years ago. Only what stood by then is drawn.");
    expect(wrapper.text()).toContain("1,000 years ago, founded");
    expect(wrapper.text()).not.toMatch(/-\d/);
  });

  it("draws and keeps in the unit and the realm drawing chosen", async () => {
    // Bug: a metric campaign's land kept with a scale in miles, or Realms Off still drawing borders.
    const { press } = await screen();
    await press("Off");
    expect(env.jobs.at(-1)!.options.zoning).toBe("off");
    await press("Kilometres");
    await press("Keep this map");
    const { job, asked } = await keptJob();
    expect(asked.unit).toBe("km");
    expect(job.options).toMatchObject({ units: "metres", zoning: "off" });
  });

  it("reopens a kept land as kept, fully grown", async () => {
    // Bug: the kept land replaced by a fresh one, or an imported year on the recipe hiding half the land.
    env.place = {
      ...realm,
      map_recipe: { maker: "land", land: { seed: 7, landmass: 0.9, broken: 0.1, growth: 0.3, strokes: [], pins: [] } },
    };
    await screen();
    expect(env.jobs[0].recipe).toMatchObject({ landmass: 0.9, broken: 0.1, growth: 1 });
  });

  it("asks before turning into a town map only when something is unkept", async () => {
    // Bug: a rolled land lost to a tap on Town map, or a nag on a screen nothing was done on.
    const { wrapper, press } = await screen();
    await press("Town map");
    expect(env.confirm).not.toHaveBeenCalled();
    expect(wrapper.emitted("maker")).toEqual([["town"]]);
    await press("Reroll");
    await press("Town map");
    expect(env.confirm).toHaveBeenCalled();
    expect(wrapper.emitted("maker")).toHaveLength(1);
    env.confirm.mockResolvedValueOnce(true);
    await press("Town map");
    expect(wrapper.emitted("maker")).toHaveLength(2);
  });

  /** Rings a part of the sheet with the Lock in hand, and answers the hold job it asks. */
  async function ring() {
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 283 } as DOMRect);
    const made = await screen();
    await made.press("Lock");
    const svg = made.wrapper.get('[data-testid="marks-layer"]').element;
    const draw = () => {
      const point = (type: string, x: number, y: number) =>
        svg.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
      point("pointerdown", 100, 50);
      point("pointermove", 300, 50);
      point("pointermove", 300, 200);
      point("pointerup", 300, 200);
    };
    const found = async (yes: boolean) => {
      env.replies.at(-1)?.({ hold: { found: yes } });
      await flushPromises();
    };
    const holds = () => (env.jobs.at(-1)!.recipe as unknown as { holds: unknown[] }).holds;
    draw();
    await flushPromises();
    return { ...made, draw, found, holds };
  }

  it("holds a ringed stretch, keeps it through a slider, undoes it, and drops it on a reroll", async () => {
    // Bug: the ring never asked of the land, the hold lost to a slider, no way back, or carried to the next land.
    const { found, holds, press, slider, wrapper } = await ring();
    expect(env.jobs.at(-1)!.output).toBe("hold");
    await found(true);
    expect(holds()).toHaveLength(1);
    await answer();
    await slider("Land mass").setValue("80");
    await answer();
    expect(holds()).toHaveLength(1);
    await press("Undo");
    expect(holds()).toEqual([]);
    expect(wrapper.text()).toContain("Draw a ring round a stretch of border.");
  });

  it("says when a kept ring no longer touches the drawn border (bug: a hold that silently holds nothing)", async () => {
    const { found, holds, slider, wrapper } = await ring();
    await found(true);
    await answer();
    await slider("Land mass").setValue("80");
    env.replies.at(-1)?.({ bitmap: { width: 4, height: 3, close: vi.fn() }, view: { cx: 0, cy: 0, width: 640_000 }, held: [{ id: "h", lines: [] }] });
    await flushPromises();
    expect(wrapper.text()).toContain("so it holds nothing");
    expect(holds()).toHaveLength(1);
  });

  it("drops a hold on a reroll", async () => {
    // Bug: the Lock's ring carried to a land whose borders it was never drawn round.
    const { found, holds, press, button } = await ring();
    await found(true);
    await answer();
    await press("Reroll");
    expect(holds()).toEqual([]);
    // Undo must not bring the old land's ring back onto the new one.
    expect(button("Undo").attributes("disabled")).toBeDefined();
  });

  it("says no border runs through an empty ring, and stores nothing", async () => {
    // Bug: a ring in open sea kept as a held stretch, or refused with the town's words.
    const { found, holds, wrapper } = await ring();
    await found(false);
    expect(wrapper.text()).toContain("No border runs through that ring.");
    expect(holds()).toEqual([]);
  });

  it("drops a hold still being taken when the land is changed under it, and keeps Keep off until it lands", async () => {
    // Bug: a ring judged against the old land stored on the new one, or a map kept while its hold is on its way.
    const { holds, slider, button, wrapper } = await ring();
    expect(button("Keep this map").attributes("disabled")).toBeDefined();
    const taking = env.replies.at(-1)!;
    await slider("Land mass").setValue("80");
    await answer();
    taking({ hold: { found: true } });
    await flushPromises();
    expect(holds()).toEqual([]);
    expect(wrapper.text()).toContain("so nothing was locked");
  });

  it.each([
    [0, true],
    [0.5, false],
  ])("warns that borders stand still only when Contested is at its lowest (%s)", async (contested, warned) => {
    // Bug: a DM holding borders that never move anyway, with nothing to say so.
    env.place = {
      ...realm,
      map_recipe: { maker: "land", land: { seed: 7, landmass: 0.5, broken: 0.5, growth: 1, contested, strokes: [], pins: [] } },
    };
    const { press, wrapper } = await screen();
    await press("Lock");
    expect(wrapper.text().includes("Borders only move on a land with Contested")).toBe(warned);
  });

  it("never says Generate or AI", async () => {
    const { wrapper } = await screen();
    expect(wrapper.text()).not.toMatch(/generat|\bAI\b/i);
  });
});
