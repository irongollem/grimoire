import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { inkPixelRatio, useInkPreview } from "@/mapwright/composables/useInkPreview";
import { InkSupersededError } from "@/mapwright/public/inkClient";
import type { Mood } from "@/mapwright/public/ink";

const ink = vi.hoisted(() => ({ dispose: vi.fn() }));
vi.mock("@/mapwright/public/inkClient", () => ({
  InkSupersededError: class extends Error {},
  createInkClient: () => ({ dispose: ink.dispose }),
}));

interface Recipe { mood: Mood; hand: string }
const mood = { light: "day", season: "summer", water: "water" } as unknown as Mood;
const calls: { of: Recipe; output: string; resolve: (r: unknown) => void; reject: (e: unknown) => void }[] = [];
const reply = (width: number) => ({ bitmap: { width, height: 2, close: vi.fn() }, view: { cx: 0, cy: 0, width } });

function host() {
  const canvas = document.createElement("canvas");
  let preview!: ReturnType<typeof useInkPreview<Recipe, { bitmap?: ImageBitmap; png?: Blob; view: { cx: number; cy: number; width: number }; printed: string[] }>>;
  const wrapper = mount(
    defineComponent({
      setup() {
        preview = useInkPreview<Recipe, { bitmap?: ImageBitmap; png?: Blob; view: { cx: number; cy: number; width: number }; printed: string[] }>(
          () => canvas,
          (_client, of, output) => new Promise((resolve, reject) => calls.push({ of, output, resolve: resolve as (r: unknown) => void, reject })),
        );
        return () => h("div");
      },
    }),
  );
  return { canvas, preview, wrapper };
}
const open = () => {
  const made = host();
  made.preview.show({ mood, hand: "a" }, "metres");
  return made;
};
const settle = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  calls.length = 0;
  ink.dispose.mockClear();
});

describe("useInkPreview", () => {
  it("stays busy when a drawing is superseded (bug: the spinner ends and Keep opens while the newer drawing is on its way)", async () => {
    const { preview } = open();
    calls[0].reject(new InkSupersededError("old"));
    await settle();
    expect(preview.busy.value).toBe(true);
    expect(preview.failure.value).toBeNull();
  });

  it("drops a reply that lands after close (bug: the last place's picture painted on the next)", async () => {
    const { canvas, preview } = open();
    const late = reply(77);
    preview.close();
    calls[0].resolve(late);
    await settle();
    expect(late.bitmap.close).toHaveBeenCalled();
    expect(canvas.width).not.toBe(77);
    expect(preview.result.value).toBeNull();
  });

  it("says so when a reply carries no picture, and stops being busy (bug: a blank sheet that looks drawn)", async () => {
    const { preview } = open();
    calls[0].resolve({ view: {} });
    await settle();
    expect(preview.failure.value).toBe("The map was drawn, but there was no picture to show.");
    expect(preview.busy.value).toBe(false);
  });

  it("restyles one mood field and keeps the others (bug: the whole mood replaced by the patch)", () => {
    const { preview } = open();
    preview.restyle({ mood: { light: "night" } });
    expect(preview.recipe.value).toEqual({ hand: "a", mood: { ...mood, light: "night" } });
    expect(calls).toHaveLength(2);
  });

  it("refuses a PNG with no map, and one that came back without bytes (bug: an empty picture kept)", async () => {
    const { preview } = host();
    await expect(preview.png()).rejects.toThrow("There is no map to keep yet.");
    preview.show({ mood, hand: "a" }, "feet");
    const kept = preview.png();
    calls[1].resolve({ view: {} });
    await expect(kept).rejects.toThrow("The map could not be saved as a picture.");
  });

  it("records on the recipe it keeps what the picture lettered (bug: no warning that a hidden place is named on it)", async () => {
    const { preview } = open();
    const kept = preview.png();
    calls[1].resolve({ png: new Blob(), view: {}, printed: ["Market Hall"] });
    expect((await kept).recipe).toEqual({ mood, hand: "a", printed: ["Market Hall"] });
  });

  it("disposes the renderer and ignores late replies on unmount (bug: a worker left running per visit)", async () => {
    const { canvas, wrapper } = open();
    wrapper.unmount();
    calls[0].resolve(reply(55));
    await settle();
    expect(ink.dispose).toHaveBeenCalled();
    expect(canvas.width).not.toBe(55);
  });

  it("draws the kept picture sharp and a draft at one to one (bug: a kept map at screen or draft resolution)", () => {
    vi.stubGlobal("devicePixelRatio", 3);
    expect([inkPixelRatio("png", "final"), inkPixelRatio("bitmap", "draft"), inkPixelRatio("bitmap", "final")]).toEqual([2, 1, 2]);
    vi.unstubAllGlobals();
  });
});
