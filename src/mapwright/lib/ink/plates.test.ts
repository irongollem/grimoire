import { describe, expect, it } from "vitest";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { bedWaterNames, renderScene, type Plate } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import type { InkScene, LayerId } from "@/mapwright/lib/ink/types";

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
