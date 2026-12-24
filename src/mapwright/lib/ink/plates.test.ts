import { describe, expect, it } from "vitest";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { renderScene, type Plate } from "@/mapwright/lib/ink/render";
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
    expect(drawn).toEqual([2, 4]);
    expect(cache).toEqual({ base: null, ink: null });
  });

  it("is the base and the ink alone when bare (bug: names or a frame sent to the painter)", () => {
    expect(played("bare").drawn).toEqual(["base", "ink"]);
    expect(played(undefined).drawn).toEqual(["base", "ink", 2, 3, 4, 5]);
  });
});

