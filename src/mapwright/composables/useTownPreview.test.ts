import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { InkSupersededError } from "@/mapwright/public/inkClient";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

const ink = vi.hoisted(() => ({
  calls: [] as { job: { recipe: Record<string, unknown> }; grows?: boolean; resolve: (r: unknown) => void; reject: (e: unknown) => void }[],
  dispose: vi.fn(),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    render: (job: { recipe: Record<string, unknown> }, _onPhase?: unknown, onGrowth?: unknown) =>
      new Promise((resolve, reject) => ink.calls.push({ job, grows: !!onGrowth, resolve, reject })),
    dispose: ink.dispose,
  }),
}));

const recipe = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const reply = (width: number) => ({ bitmap: { width, height: 10, close: vi.fn() }, view: { cx: width, cy: 0, width } });

function host() {
  const canvas = document.createElement("canvas");
  let preview!: ReturnType<typeof useTownPreview>;
  const wrapper = mount(
    defineComponent({
      setup() {
        preview = useTownPreview(() => canvas);
        return () => h("div");
      },
    }),
  );
  return { canvas, preview, wrapper };
}

beforeEach(() => {
  ink.calls.length = 0;
  ink.dispose.mockClear();
});

describe("useTownPreview", () => {
  it("shows a town growing on a first open and a reroll, and not when the same town is redrawn or a window", async () => {
    // Bug: a growth played over the map at every slider move, on a window, or never.
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(1));
    await vi.waitFor(() => expect(preview.busy.value).toBe(false));
    preview.change({ sprawl: 0.9 });
    preview.reroll();
    preview.open(recipe, { name: "Ashby", units: "feet", lens: { view: { cx: 0, cy: 0, width: 500 }, name: "Old Ward", sentence: "" } });
    expect(ink.calls.map((call) => call.grows)).toEqual([true, false, true, false]);
  });

  it("has a sheet up at once on a first open, and drops it when the drawing fails", async () => {
    // Bug: a spinner over nothing while the town grows, or a sketch left standing as if it were the map.
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    expect(preview.sketching.value).toBe(true);
    ink.calls[0].reject(new Error("too large"));
    await vi.waitFor(() => expect(preview.failure.value).toBe("too large"));
    expect(preview.sketching.value).toBe(false);
  });

  it("does not paint an older reply that lands after a newer one", async () => {
    const { canvas, preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.change({ sprawl: 0.9 });
    const old = reply(111);
    ink.calls[1].resolve(reply(222));
    ink.calls[0].resolve(old);
    await vi.waitFor(() => expect(old.bitmap.close).toHaveBeenCalled());
    expect(canvas.width).toBe(222);
    expect(preview.result.value?.view.width).toBe(222);
  });

  it("changes nothing but the population in the jobs of a population drag, so the model is not regrown", () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.change({ population: 400 }, "draft");
    preview.change({ population: 900 }, "draft");
    const keys = ink.calls.map((c) => JSON.stringify({ ...c.job.recipe, population: 0 }));
    expect(new Set(keys).size).toBe(1);
    expect(ink.calls.map((c) => c.job.recipe.population)).toEqual([2800, 400, 900]);
  });

  it("stays busy over a superseded drawing, which a newer one is about to replace (bug: an error shows, or Keep lights up early)", async () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.change({ sprawl: 0.9 });
    ink.calls[0].reject(new InkSupersededError());
    await new Promise((resolve) => setTimeout(resolve));
    expect(preview.busy.value).toBe(true);
    expect(preview.failure.value).toBeNull();
  });

  it("shows why a drawing failed, but not for one already replaced", async () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.change({ sprawl: 0.9 });
    ink.calls[0].reject(new Error("stale"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(preview.failure.value).toBeNull();
    ink.calls[1].reject(new Error("too many roads"));
    await vi.waitFor(() => expect(preview.failure.value).toBe("too many roads"));
    expect(preview.busy.value).toBe(false);
  });

  it("drops a reply that lands after the town was closed (bug: the last place's map appears on the next)", async () => {
    const { canvas, preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.close();
    const late = reply(333);
    ink.calls[0].resolve(late);
    await vi.waitFor(() => expect(late.bitmap.close).toHaveBeenCalled());
    expect(preview.result.value).toBeNull();
    expect(canvas.width).not.toBe(333);
  });

  it("keeps the framing while strokes are painted, and frames on the town again after (bug: the map jumps under the brush)", async () => {
    const { preview } = host();
    const viewOf = (i: number) => (ink.calls[i].job as unknown as { view: unknown }).view;
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(100));
    await vi.waitFor(() => expect(preview.result.value).not.toBeNull());
    preview.paint({ strokes: [], scars: [] });
    ink.calls[1].resolve(reply(200));
    await vi.waitFor(() => expect(preview.result.value?.view.width).toBe(200));
    preview.paint({ strokes: [], scars: [] });
    expect([viewOf(1), viewOf(2)]).toEqual([reply(100).view, reply(100).view]);
    preview.release();
    expect(viewOf(3)).toBeNull();
    preview.paint({ strokes: [], scars: [] });
    preview.change({ sprawl: 0.9 });
    expect(viewOf(5)).toBeNull();
  });

  it("keeps a picture framed as a reopen would frame it, with the brush still out (bug: pins carried from a frame no reopen gives)", async () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(100));
    await vi.waitFor(() => expect(preview.result.value).not.toBeNull());
    preview.paint({ strokes: [], scars: [] });
    void preview.png();
    expect((ink.calls[2].job as unknown as { output: string; view: unknown }).output).toBe("png");
    expect((ink.calls[2].job as unknown as { view: unknown }).view).toBeNull();
  });

  it("keeps the map in its mood, hand and paint (bug: a kept picture drawn in the default mood)", () => {
    const { preview } = host();
    const mood = { light: "night", season: "winter", water: "lava" } as const;
    preview.open({ ...recipe, hand: "quill", paint: "ink", mood }, { name: "Oakford", units: "feet" });
    void preview.png();
    const job = ink.calls[ink.calls.length - 1].job as unknown as { output: string; options: { mood: unknown; hand: unknown; paint: unknown } };
    expect(job.output).toBe("png");
    expect([job.options.mood, job.options.hand, job.options.paint]).toEqual([mood, "quill", "ink"]);
  });

  it("keeps the map in its culture, in the picture and in the lock (bug: a kept dwarven map drawn as a human one)", () => {
    const { preview } = host();
    preview.open({ ...recipe, culture: "dwarven" }, { name: "Oakford", units: "feet" });
    void preview.png();
    void preview.takeLock("l", [[0, 0], [9, 0], [9, 9]]);
    const cultures = ink.calls.map((c) => (c.job as unknown as { options: { culture: unknown } }).options.culture);
    expect(cultures).toEqual(["dwarven", "dwarven", "dwarven"]);
  });

  it("stops the worker when the screen goes", () => {
    const { wrapper } = host();
    wrapper.unmount();
    expect(ink.dispose).toHaveBeenCalled();
  });
});

describe("useTownPreview marks", () => {
  it.each([["pins"], ["locks"]] as const)("holds the frame while %s change (bug: the sheet jumps from under the finger)", async (key) => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(111));
    await vi.waitFor(() => expect(preview.result.value).not.toBeNull());
    preview.change({ [key]: [] });
    expect((ink.calls[1].job as { view?: unknown }).view).toEqual({ cx: 111, cy: 0, width: 111 });
  });

  it("paints a harm onto the same town, framed as it was (bug: the town regrown, or the map moving, at each scar)", async () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(111));
    await vi.waitFor(() => expect(preview.result.value).not.toBeNull());
    const town = preview.recipe.value!.town;
    const scar = { id: "s", kind: "burned" as const, radius: 40, paths: [[[0, 0] as [number, number]]] };
    preview.paint({ strokes: [...town.strokes], scars: [scar] });
    expect(preview.recipe.value!.town).toBe(town);
    const job = ink.calls[1].job as unknown as { recipe: unknown; options: { scars: unknown }; view: unknown };
    expect(job.recipe).toEqual(ink.calls[0].job.recipe);
    expect([job.options.scars, job.view]).toEqual([[scar], reply(111).view]);
  });

  it("asks the worker for a lock with the recipe on screen, and draws nothing", async () => {
    const { preview, canvas } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    const ring: [number, number][] = [
      [0, 0],
      [9, 0],
      [9, 9],
    ];
    const asked = preview.takeLock("l", ring);
    const job = ink.calls[1].job as unknown as { output: string; lock: unknown; recipe: { seed: number } };
    expect([job.output, job.lock, job.recipe.seed]).toEqual(["lock", { id: "l", ring }, recipe.town.seed]);
    const before = canvas.width;
    ink.calls[1].resolve({ lock: { id: "l" } });
    expect(await asked).toEqual({ id: "l" });
    expect(canvas.width).toBe(before);
  });

  it("asks the worker what stands at a point of the recipe on screen, and leaves the picture alone (bug: a tap greys the screen or wipes the map)", async () => {
    const { preview, canvas } = host();
    expect(await preview.hitAt([3, 4], 2)).toBeNull();
    expect(ink.calls).toHaveLength(0);
    preview.open(recipe, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(111));
    await vi.waitFor(() => expect(preview.busy.value).toBe(false));
    const shown = preview.result.value;
    const asked = preview.hitAt([3, 4], 2);
    expect(preview.busy.value).toBe(false);
    const job = ink.calls[1].job as unknown as { output: string; hit: unknown; recipe: { seed: number } };
    expect([job.output, job.hit, job.recipe.seed]).toEqual(["hit", { point: [3, 4], slopMetres: 2 }, recipe.town.seed]);
    ink.calls[1].resolve({ hit: { id: "h" } });
    expect(await asked).toEqual({ id: "h" });
    expect(preview.result.value).toBe(shown);
    expect(canvas.width).toBe(111);
  });

  it("cuts and looks closely at today's town of the recipe on screen, and leaves the picture alone (bug: a cut of a past town, or the close-up painted on the sheet)", async () => {
    const { preview, canvas } = host();
    const frame = { cx: 5, cy: 6, squares: 24 };
    expect(await preview.cutAt(frame)).toBeNull();
    expect(await preview.closeUp(frame)).toBeNull();
    preview.open({ ...recipe, hand: "monk" }, { name: "Ashby", units: "feet" });
    ink.calls[0].resolve(reply(111));
    await vi.waitFor(() => expect(preview.busy.value).toBe(false));
    preview.look({ population: 100, decline: "none" });
    ink.calls[1].resolve(reply(111));
    await vi.waitFor(() => expect(preview.busy.value).toBe(false));
    const cutting = preview.cutAt(frame);
    const closing = preview.closeUp(frame);
    type Asked = { output: string; cut?: unknown; view: unknown; recipe: { population: number }; options: { labels: boolean; furniture: boolean } };
    const [cut, close] = ink.calls.slice(2).map((call) => call.job as unknown as Asked);
    expect([cut.output, cut.cut, cut.recipe.population]).toEqual(["cut", frame, recipe.town.population]);
    expect([close.output, close.view, close.recipe.population, close.options.labels, close.options.furniture]).toEqual([
      "closeup",
      { cx: 5, cy: 6, width: 24 * 1.524 },
      recipe.town.population,
      false,
      false,
    ]);
    // Bug: a Monk town's close-up shows little pictures of houses, not the walls the cut will make.
    expect((close.options as { hand?: string }).hand).toBe("quill");
    const bitmap = { width: 800 };
    ink.calls[2].resolve({ cutting: { anchors: ["a"] } });
    ink.calls[3].resolve({ bitmap });
    expect(await cutting).toEqual({ anchors: ["a"] });
    expect(await closing).toBe(bitmap);
    expect(canvas.width).toBe(111);
  });

  it("restyles one mood field and keeps the others (bug: choosing Night resets the season and the water)", async () => {
    const { preview } = host();
    preview.open({ ...recipe, mood: { light: "day", season: "winter", water: "ice" } }, { name: "Oakford", units: "feet" });
    preview.restyle({ mood: { light: "night" } });
    expect(preview.recipe.value?.mood).toEqual({ light: "night", season: "winter", water: "ice" });
    expect((ink.calls[ink.calls.length - 1].job as unknown as { options: { mood: unknown } }).options.mood).toEqual({ light: "night", season: "winter", water: "ice" });
  });

  it("restyles the decline alone and draws it (bug: choosing Ruined resets the culture, or never reaches the ink)", () => {
    const { preview } = host();
    preview.open({ ...recipe, culture: "dwarven" }, { name: "Oakford", units: "feet" });
    preview.restyle({ decline: "ruined" });
    expect(preview.recipe.value).toMatchObject({ decline: "ruined", culture: "dwarven" });
    expect((ink.calls[ink.calls.length - 1].job as unknown as { options: { decline: unknown } }).options.decline).toBe("ruined");
  });

  it("restyles the culture alone (bug: choosing Elven resets the hand, the paint or the mood)", () => {
    const { preview } = host();
    preview.open({ ...recipe, hand: "quill", mood: { light: "night", season: "winter", water: "ice" } }, { name: "Oakford", units: "feet" });
    preview.restyle({ culture: "elven" });
    expect(preview.recipe.value).toMatchObject({ culture: "elven", hand: "quill", mood: { light: "night", season: "winter", water: "ice" } });
    expect((ink.calls[ink.calls.length - 1].job as unknown as { options: { culture: unknown } }).options.culture).toBe("elven");
  });
});

describe("useTownPreview's look back", () => {
  const job = () => ink.calls.at(-1)!.job as unknown as { recipe: { population: number }; options: { decline: string }; view: unknown };

  it("draws the past on screen only; a lock and the next change read today (bug: the past kept, or locked)", async () => {
    const { preview } = host();
    preview.open({ ...recipe, decline: "ruined" }, { name: "Ashby", units: "feet" });
    preview.look({ population: 960, decline: "none" });
    expect(job()).toMatchObject({ recipe: { population: 960 }, options: { decline: "none" }, view: null });
    void preview.takeLock("l", []).catch(() => {});
    expect(job()).toMatchObject({ recipe: { population: 2800 }, options: { decline: "ruined" } });
    preview.change({ sprawl: 0.9 });
    expect(job().recipe.population).toBe(2800);
  });

  it("does not draw today again when already there, and redraws a drafted year once let go (bug: a draft picture left up)", () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.look(null);
    expect(ink.calls).toHaveLength(1);
    preview.look({ population: 960, decline: "none" }, "draft");
    preview.look({ population: 960, decline: "none" });
    expect(ink.calls).toHaveLength(3);
  });

  it("draws the same year again when only its cause changes (bug: frost chosen while looking back shows nothing)", () => {
    const { preview } = host();
    preview.open(recipe, { name: "Ashby", units: "feet" });
    preview.look({ population: 960, decline: "waning" });
    preview.look({ population: 960, decline: "waning", cause: "frost" });
    expect(ink.calls).toHaveLength(3);
    expect(job().options).toMatchObject({ cause: "frost" });
  });
});

describe("useTownPreview and the child places", () => {
  it("leaves their names off every drawing, the kept one included (bug: a hidden place named on the players' picture)", () => {
    let preview!: ReturnType<typeof useTownPreview>;
    mount(
      defineComponent({
        setup() {
          preview = useTownPreview(() => null, () => ["Market Hall"]);
          return () => h("div");
        },
      }),
    );
    preview.open(recipe, { name: "Ashby", units: "feet" });
    void preview.png();
    const asked = ink.calls.map((call) => (call.job as unknown as { output: string; options: { unlettered: string[] } }));
    expect(asked.map((job) => [job.output, job.options.unlettered])).toEqual([
      ["bitmap", ["Market Hall"]],
      ["png", ["Market Hall"]],
    ]);
  });
});
