import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { useLandPreview } from "@/mapwright/composables/useLandPreview";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import { InkSupersededError } from "@/mapwright/public/inkClient";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";

interface Asked {
  recipe: { seed: number; growth: number };
  options: Record<string, unknown>;
  view: unknown;
  output: string;
  quality: string;
}
const ink = vi.hoisted(() => ({
  calls: [] as { job: Asked; resolve: (r: unknown) => void; reject: (e: unknown) => void }[],
  dispose: vi.fn(),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    renderLand: (job: Asked) => new Promise((resolve, reject) => ink.calls.push({ job, resolve, reject })),
    dispose: ink.dispose,
  }),
}));

const recipe: LandMapRecipe = {
  maker: "land",
  hand: "quill",
  paint: "watercolour",
  mood: DEFAULT_MOOD,
  culture: "human",
  zoning: "edges",
  decline: "none",
  land: rolledLand(),
};
const reply = (width: number) => ({ bitmap: { width, height: 10, close: vi.fn() }, view: { cx: 0, cy: 0, width } });
const opening = { name: null, units: "feet" } as const;

function host() {
  const canvas = document.createElement("canvas");
  let preview!: ReturnType<typeof useLandPreview>;
  const wrapper = mount(
    defineComponent({
      setup() {
        preview = useLandPreview(() => canvas);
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

describe("useLandPreview", () => {
  it("does not paint an older reply that lands after a newer one", async () => {
    // Bug: a slow drawing of last year's land painted over the one the slider now asks for.
    const { canvas, preview } = host();
    preview.open(recipe, opening);
    preview.change({ growth: 0.4 });
    const old = reply(111);
    ink.calls[1].resolve(reply(222));
    ink.calls[0].resolve(old);
    await vi.waitFor(() => expect(old.bitmap.close).toHaveBeenCalled());
    expect(canvas.width).toBe(222);
    expect(preview.result.value?.view.width).toBe(222);
  });

  it("changes only the year in the jobs of a year drag, so the land is not regenerated", () => {
    // Bug: a year change that also changes another field of the recipe, which is the model's key in the worker.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.change({ growth: 0.2 }, "draft");
    preview.change({ growth: 0.6 }, "draft");
    const keys = ink.calls.map((call) => JSON.stringify({ ...call.job.recipe, growth: 0 }));
    expect(new Set(keys).size).toBe(1);
    expect(ink.calls.map((call) => [call.job.recipe.growth, call.job.quality])).toEqual([
      [1, "final"],
      [0.2, "draft"],
      [0.6, "draft"],
    ]);
  });

  it("stays busy over a superseded drawing and shows why a replaced one failed only when it is the latest", async () => {
    // Bug: an error flashing each time a slider overtakes a drawing, or a real failure swallowed.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.change({ growth: 0.5 });
    ink.calls[0].reject(new Error("stale"));
    // The client rejects the older bitmap when a newer one is asked for; the newer one ends the busy state.
    ink.calls[1].reject(new InkSupersededError());
    await new Promise((resolve) => setTimeout(resolve));
    expect(preview.busy.value).toBe(true);
    expect(preview.failure.value).toBeNull();
    preview.change({ growth: 0.7 });
    ink.calls[2].reject(new Error("too many rivers"));
    await vi.waitFor(() => expect(preview.failure.value).toBe("too many rivers"));
    expect(preview.busy.value).toBe(false);
  });

  it("drops a reply that lands after the land was closed", async () => {
    // Bug: the last land's map appears on the next one.
    const { canvas, preview } = host();
    preview.open(recipe, opening);
    preview.close();
    const late = reply(333);
    ink.calls[0].resolve(late);
    await vi.waitFor(() => expect(late.bitmap.close).toHaveBeenCalled());
    expect(preview.result.value).toBeNull();
    expect(canvas.width).not.toBe(333);
  });

  it("keeps the window the DM chose through every change, and shows the whole land again on null", () => {
    // Bug: a roll, a year or a stroke throwing the DM back to the whole sheet from the valley they were in.
    const { preview } = host();
    const window = { cx: 5000, cy: -3000, width: 60_000 };
    preview.open(recipe, opening);
    preview.frame(window);
    preview.change({ growth: 0.5 });
    preview.restyle({ hand: "monk" });
    preview.reroll();
    expect(ink.calls.map((call) => call.job.view)).toEqual([null, window, window, window, window]);
    preview.frame(null);
    expect(ink.calls[5].job.view).toBeNull();
  });

  it("restyles one mood field and keeps the others, and the style never reaches the land", () => {
    // Bug: choosing Night resets the season; or a zoning change altering the recipe the worker keys the land on.
    const { preview } = host();
    preview.open({ ...recipe, mood: { light: "day", season: "winter", water: "ice" } }, opening);
    preview.restyle({ mood: { light: "night" }, zoning: "filled" });
    const job = ink.calls[ink.calls.length - 1].job;
    expect(job.options.mood).toEqual({ light: "night", season: "winter", water: "ice" });
    expect(job.options.zoning).toBe("filled");
    expect(job.recipe).toEqual(recipe.land);
  });

  it("draws a fall without rolling the land again, with its cause, and the cause goes when it is cleared", () => {
    // Bug: decline routed through `change`, so each step of the fall regenerates (and moves) the land; or a cleared cause left on.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.restyle({ decline: "ruined", declineCause: "frost" });
    let job = ink.calls[ink.calls.length - 1].job;
    expect(job.options).toMatchObject({ decline: "ruined", cause: "frost" });
    expect(job.recipe).toEqual(recipe.land);
    preview.restyle({ declineCause: undefined });
    job = ink.calls[ink.calls.length - 1].job;
    expect(job.options.decline).toBe("ruined");
    expect(job.options).not.toHaveProperty("cause");
  });

  it("opens on the view a kept picture was drawn with, and keeps a picture in its mood and units", async () => {
    // Bug: a reopened land framed on the whole sheet, or a kept picture drawn in the default mood.
    const { preview } = host();
    const kept = { cx: 1, cy: 2, width: 90_000 };
    preview.open({ ...recipe, keptView: kept, paint: "ink", mood: { light: "night", season: "winter", water: "lava" } }, { name: "Orrin", units: "metres" });
    const saved = preview.png();
    const job = ink.calls[ink.calls.length - 1].job;
    expect(job.output).toBe("png");
    expect(job.view).toEqual(kept);
    expect(job.options).toMatchObject({ paint: "ink", units: "metres", title: { name: "Orrin" }, mood: { light: "night" } });
    ink.calls[1].resolve({ png: new Blob(["x"]), view: kept });
    expect((await saved).view).toEqual(kept);
  });

  it("draws a year looked at without changing the recipe, and draws today again on null", () => {
    // Bug: the year slider writing its year into the recipe, so Keep saves a land of long ago.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.3);
    preview.restyle({ hand: "monk" });
    preview.look(null);
    expect(ink.calls.map((call) => call.job.recipe.growth)).toEqual([1, 0.3, 0.3, 1]);
    expect(preview.recipe.value?.land.growth).toBe(1);
  });

  it("keeps today's land in the picture while a past year is on screen", () => {
    // Bug: a kept picture missing every town founded after the year the DM was looking at.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.2);
    void preview.png();
    const job = ink.calls[ink.calls.length - 1].job;
    expect([job.output, job.recipe.growth]).toEqual(["png", 1]);
  });

  it("returns to today on a change to the land or a reroll", () => {
    // Bug: a slider or a roll that draws the new land as it stood in the year last looked at.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.2);
    preview.change({ landmass: 0.8 });
    preview.look(0.2);
    preview.reroll();
    expect(ink.calls.map((call) => call.job.recipe.growth)).toEqual([1, 0.2, 1, 0.2, 1]);
  });

  it("draws the year once more when the slider is let go on it, and not again after that", () => {
    // Bug: the picture left at draft sharpness, or redrawn on every repeat of the same year.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.4, "draft");
    preview.look(0.4);
    preview.look(0.4);
    expect(ink.calls.map((call) => call.job.quality)).toEqual(["final", "draft", "final"]);
  });

  it("does not open the next land in the year looked at on the last one", () => {
    // Bug: a place opened after another showing its land as it was centuries ago.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.2);
    preview.open(recipe, opening);
    expect(ink.calls[2].job.recipe.growth).toBe(1);
  });

  it("stops the worker when the screen goes", () => {
    const { wrapper } = host();
    wrapper.unmount();
    expect(ink.dispose).toHaveBeenCalled();
  });

  it("drops the removals on a seed reroll and carries what the DM kept", () => {
    // Bug: a place taken off the old land removing whatever the new seed grew at that id, or a rename lost.
    const { preview } = host();
    const land = { ...recipe.land, edits: [{ of: "s-1-1", gone: true as const }, { of: "r-2-2", name: "Old Keep" }] };
    preview.open({ ...recipe, land }, opening);
    preview.reroll();
    expect(preview.recipe.value?.land.edits).toEqual([{ of: "r-2-2", name: "Old Keep" }]);
    expect(preview.recipe.value?.land.seed).not.toBe(land.seed);
  });

  it("drops the holds on a seed reroll and keeps them through any other change", () => {
    // Bug: a ring round a border of the old land holding whatever the new seed grew under it, or a slider forgetting it.
    const { preview } = host();
    const holds = [{ id: "h", ring: [[0, 0], [1, 0], [1, 1]] as [number, number][] }];
    preview.open({ ...recipe, land: { ...recipe.land, holds } }, opening);
    preview.change({ landmass: 0.3 });
    expect(preview.recipe.value?.land.holds).toEqual(holds);
    preview.reroll();
    expect(preview.recipe.value?.land.holds).toEqual([]);
  });

  it("takes a hold from today's land without drawing, null where no border runs", async () => {
    // Bug: a hold asked of the year looked at, or a ring with no border in it stored as a held stretch.
    const { preview } = host();
    preview.open(recipe, opening);
    preview.look(0.2);
    const ring: [number, number][] = [[0, 0], [1, 0], [1, 1]];
    const taken = preview.takeHold("h", ring);
    const job = ink.calls[ink.calls.length - 1].job;
    expect([job.output, job.recipe.growth]).toEqual(["hold", 1]);
    ink.calls[ink.calls.length - 1].resolve({ hold: { found: true } });
    expect(await taken).toEqual({ id: "h", ring });
    const none = preview.takeHold("i", ring);
    ink.calls[ink.calls.length - 1].resolve({ hold: { found: false } });
    expect(await none).toBeNull();
    const broken = preview.takeHold("j", ring);
    ink.calls[ink.calls.length - 1].resolve({});
    await expect(broken).rejects.toThrow();
  });

  it("keeps the edits through any other change", () => {
    // Bug: a slider move forgetting the DM's edits.
    const { preview } = host();
    const edits = [{ of: "s-1-1", gone: true as const }];
    preview.open({ ...recipe, land: { ...recipe.land, edits } }, opening);
    preview.change({ landmass: 0.3 });
    expect(preview.recipe.value?.land.edits).toEqual(edits);
  });
});

describe("useLandPreview and the child places", () => {
  it("leaves their names off every drawing, the kept one included (bug: a hidden place named on the players' picture)", () => {
    let preview!: ReturnType<typeof useLandPreview>;
    mount(
      defineComponent({
        setup() {
          preview = useLandPreview(() => null, () => ["Ashford"]);
          return () => h("div");
        },
      }),
    );
    preview.open(recipe, opening);
    void preview.png();
    expect(ink.calls.map((call) => [call.job.output, call.job.options.unlettered])).toEqual([
      ["bitmap", ["Ashford"]],
      ["png", ["Ashford"]],
    ]);
  });
});
