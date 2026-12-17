import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";

const ink = vi.hoisted(() => ({
  calls: [] as { job: { recipe: Record<string, unknown> }; resolve: (r: unknown) => void }[],
  dispose: vi.fn(),
}));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({
    render: (job: { recipe: Record<string, unknown> }) =>
      new Promise((resolve) => ink.calls.push({ job, resolve })),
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
  it("does not paint an older reply that lands after a newer one", async () => {
    const { canvas, preview } = host();
    preview.open(recipe, { name: "Ashby", stored: false, units: "feet" });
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
    preview.open(recipe, { name: "Ashby", stored: false, units: "feet" });
    preview.change({ population: 400 }, "draft");
    preview.change({ population: 900 }, "draft");
    const keys = ink.calls.map((c) => JSON.stringify({ ...c.job.recipe, population: 0 }));
    expect(new Set(keys).size).toBe(1);
    expect(ink.calls.map((c) => c.job.recipe.population)).toEqual([2800, 400, 900]);
  });

  it("stops the worker when the screen goes", () => {
    const { wrapper } = host();
    wrapper.unmount();
    expect(ink.dispose).toHaveBeenCalled();
  });
});
