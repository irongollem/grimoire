import { describe, expect, it, vi } from "vitest";
import { createInkRunner, type InkEnv, type LandRenderJob, type TownRenderJob } from "@/mapwright/lib/ink/inkJobs";
import { landInput, landOptions, testLand, withRealms } from "@/mapwright/lib/ink/land/landSceneKit";
import { buildLandScene } from "@/mapwright/lib/ink/land/landScene";
import * as landSceneModule from "@/mapwright/lib/ink/land/landScene";
import { createOpList, fakeMeasurer } from "@/mapwright/lib/ink/opList";
import { bedWaterNames, renderScene, type CanvasLike, type Plate } from "@/mapwright/lib/ink/render";
import { buildScene } from "@/mapwright/lib/ink/scene";
import * as sceneModule from "@/mapwright/lib/ink/scene";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { TEST_SEED, TEST_VIEW, testTown } from "@/mapwright/lib/ink/testTown";
import type { InkScene, LayerId, Op } from "@/mapwright/lib/ink/types";
import { DEFAULT_MOOD, type InkOptions } from "@/mapwright/public/ink";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import type { TownRecipe } from "@/mapwright/public/town";

const options: InkOptions = { hand: "quill", paint: "watercolour", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {} };
const recipe: TownRecipe = { seed: 1456, strokes: [], pins: [], population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };

const townJob = (over: Partial<TownRenderJob> = {}): TownRenderJob => ({ kind: "render", recipe, options, size: { width: 1600, height: 1131 }, pixelRatio: 1, view: null, output: "png", ...over });
const landJob = (over: Partial<LandRenderJob> = {}): LandRenderJob => ({ kind: "render-land", recipe: rolledLand(), options: landOptions(), size: { width: 1600, height: 1131 }, pixelRatio: 1, view: null, output: "png", ...over });

const townScene = (lettered?: boolean) =>
  buildScene({ model: testTown(), t: 1, view: TEST_VIEW, size: { width: 1600, height: 1131 }, seed: TEST_SEED, options, measure: fakeMeasurer, ...(lettered === undefined ? {} : { lettered }) });
const realmed = withRealms(testLand());
const landScene = (lettered?: boolean) => buildLandScene(landInput({ model: realmed, ...(lettered === undefined ? {} : { lettered }) }));

const erases = (ops: readonly Op[]) => ops.filter((op) => "erase" in op && op.erase === true);

describe.each([
  ["town", townScene],
  ["land", landScene],
])("a bare %s scene", (_maker, scene) => {
  it("keeps every erase but the names' own (bug: all erases dropped, so roads and walls run through everything)", () => {
    const full = scene();
    const bare = scene(false);
    // The halos come last on the ink, so the bare ink is the lettered ink up to them.
    expect(bare.layers.ink).toEqual(full.layers.ink.slice(0, bare.layers.ink.length));
    const halos = full.layers.ink.slice(bare.layers.ink.length);
    expect(halos.length).toBeGreaterThan(0);
    expect(erases(halos)).toHaveLength(halos.length);
    expect(halos.some((op) => op.t === "glyph")).toBe(true);
    expect(erases(bare.layers.ink).length).toBeGreaterThan(0);
    expect(bare.layers.ink.some((op) => op.t === "glyph" && op.erase)).toBe(false);
    // Bug: the screen records as printed a name the painting's source never showed.
    expect(bare.printed).toEqual([]);
  });

  it("stays the lettered sheet where nothing is asked (bug: plate code changes the drawn map)", () => {
    expect(scene()).toEqual(scene(true));
    expect(scene().printed.length).toBeGreaterThan(0);
  });
});

/** Canvases that record, in order, the text written and the pictures drawn on each. */
function harness() {
  const canvases = recordingCanvases();
  const out: CanvasLike[] = [];
  const env: InkEnv = {
    makeCanvas: canvases.make,
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate: testTown,
    generateLand: () => testLand(),
    detailLand: () => {
      throw new Error("no window here");
    },
    toBitmap: async (canvas) => {
      out.push(canvas);
      return {} as ImageBitmap;
    },
    toPng: async (canvas) => {
      out.push(canvas);
      return new Blob();
    },
  };
  const last = () => canvases.drawnOn(out[out.length - 1]);
  return { run: createInkRunner(env), last };
}

describe("what a plate composes", () => {
  const rgba = new Uint8ClampedArray(16);
  const picture = { cols: 2, rows: 2, rgba };
  const layers = createOpList().layers;
  const op = (name: LayerId) => {
    // Each layer draws one picture of its own width, so what was played can be read back.
    const widths: Partial<Record<LayerId, "ground" | "fade" | "grain" | "granulation">> = { fade: "fade", letters: "ground", furniture: "granulation", overlay: "grain" };
    const image = widths[name];
    if (image) layers[name] = [{ t: "image", image, tile: false, alpha: 1 }];
  };
  (["fade", "letters", "furniture", "overlay"] as const).forEach(op);
  const scene: InkScene = {
    width: 100,
    height: 50,
    layers,
    images: { fade: picture, ground: { ...picture, cols: 3, rgba: new Uint8ClampedArray(24) }, granulation: { ...picture, cols: 4, rgba: new Uint8ClampedArray(32) }, grain: { ...picture, cols: 5, rgba: new Uint8ClampedArray(40) } },
    placed: [],
    water: [40, 70, 110],
    paper: [240, 230, 210],
    dropped: [],
    printed: [],
    counts: { buildings: 0, standing: 0, ops: 0 },
  };
  const played = (plate: Plate | undefined) => {
    const { make, drawnOn } = recordingCanvases();
    const cache = { base: null, ink: null };
    const out = renderScene(scene, cache, make, 1, undefined, plate);
    return { drawn: drawnOn(out).map((canvas) => (canvas === cache.base ? "base" : canvas === cache.ink ? "ink" : canvas.width)), cache };
  };

  it("is the edge, the names and the furniture for lettering (bug: grain or pins on top of the painting)", () => {
    const { drawn, cache } = played("lettering");
    // The edge, then the names' own canvas twice (their light builds up), then the furniture.
    expect(drawn).toEqual([2, 100, 100, 4]);
    expect(cache).toEqual({ base: null, ink: null });
  });

  it("is the base and the ink alone when bare (bug: names or a frame sent to the painter)", () => {
    expect(played("bare").drawn).toEqual(["base", "ink"]);
    expect(played(undefined).drawn).toEqual(["base", "ink", 2, 3, 4, 5]);
  });
});

describe("a water's name on the lettering plate", () => {
  it("is written over its beds, and once on the drawn sheet (bug: the beds never reach the plate)", () => {
    const font = { family: "serif", size: 12, weight: 400, style: "normal" } as never;
    const glyph = { t: "glyph" as const, font, x: 1, y: 1, cos: 1, sin: 0, scale: 1, text: "F", rgb: [40, 70, 110] as [number, number, number], alpha: 0.6 };
    const layers = { ...createOpList().layers, letters: [glyph] };
    const scene = { width: 100, height: 50, layers, images: {}, water: [40, 70, 110], paper: [240, 230, 210] } as unknown as InkScene;
    const written = (plate?: Plate) => {
      const canvases = recordingCanvases();
      renderScene(scene, { base: null, ink: null }, canvases.make, 1, undefined, plate);
      return canvases.written.length;
    };
    expect(written("lettering")).toBe(3 * written());
  });

  const glyph = { t: "glyph" as const, font: { family: "serif", size: 12 } as never, x: 1, y: 1, cos: 1, sin: 0, scale: 1 };
  const water = { ...glyph, text: "F", rgb: [40, 70, 110] as [number, number, number], alpha: 0.6 };
  const town = { ...glyph, text: "T", rgb: [90, 30, 20] as [number, number, number], alpha: 0.9 };
  const layers = { ...createOpList().layers, letters: [town, water] };

  it("gets a bed of paper under every name and full ink, which the drawn sheet does not (bug: lost on dark painted water)", () => {
    const bedded = bedWaterNames({ layers, paper: [240, 230, 210], water: [40, 70, 110] } as unknown as InkScene);
    expect(bedded.slice(0, 2)).toMatchObject([
      { text: "F", rgb: [240, 230, 210], halo: 11 },
      { text: "F", rgb: [240, 230, 210], halo: 6 },
    ]);
    expect(bedded.slice(2)).toEqual([town, { ...water, alpha: 1 }]);
    expect(layers.letters).toEqual([town, water]);
  });
});

describe.each([
  ["town", townJob, () => vi.spyOn(sceneModule, "buildScene")],
  ["land", landJob, () => vi.spyOn(landSceneModule, "buildLandScene")],
] as const)("a %s plate job", (_maker, job, spy) => {
  it("leaves the screen's kept layers as they were (bug: the next drawing reuses ink with no halos)", async () => {
    const { run, last } = harness();
    await run(job({ output: "bitmap" }));
    const [base, ink] = last();
    const bare = await run(job({ plate: "bare", pixelRatio: 2 }));
    expect(last()).toHaveLength(2);
    expect(last()).not.toContain(ink);
    expect(bare.printed).toEqual([]);
    const lettering = await run(job({ plate: "lettering", pixelRatio: 2 }));
    expect(lettering.printed.length).toBeGreaterThan(0);
    const built = spy();
    await run(job({ output: "bitmap" }));
    expect(last().slice(0, 2)).toEqual([base, ink]);
    expect([base.width, ink.width]).toEqual([1600, 1600]);
    expect(built.mock.calls[0][0]).toMatchObject({ parts: { base: false, ink: false }, lettered: true });
    // Bug: the kept layers are filed under the plate's size, so a sharp screen draw composes the soft ones.
    await run(job({ output: "bitmap", pixelRatio: 2 }));
    expect(built.mock.calls[1][0].parts).toEqual({ base: true, ink: true });
    built.mockRestore();
  });

  it("is ignored by a picture for the screen (bug: a stray field strips the map's names)", async () => {
    const { run } = harness();
    const shown = await run(job({ output: "bitmap", plate: "bare" }));
    expect(shown.printed.length).toBeGreaterThan(0);
  });
});
