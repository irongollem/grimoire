import { describe, expect, it } from "vitest";
import { createOpList } from "@/mapwright/lib/ink/opList";
import { renderScene, type CanvasLike, type LayerCache } from "@/mapwright/lib/ink/render";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import type { InkScene } from "@/mapwright/lib/ink/types";

const picture = { cols: 2, rows: 2, rgba: new Uint8ClampedArray(16).fill(9) };

const scene: InkScene = {
  width: 100,
  height: 50,
  layers: createOpList().layers,
  images: { fade: picture, grain: picture },
  placed: [],
  water: [40, 70, 110],
  paper: [240, 230, 210],
  dropped: [],
  printed: [],
  counts: { buildings: 0, standing: 0, ops: 0 },
};

describe("renderScene", () => {
  it("sizes by the ratio and lays the ink over the base", () => {
    // Bug: the washes composed over the linework, or a picture drawn at unit size on a dense screen.
    const { make, drawnOn } = recordingCanvases();
    const cache: LayerCache = { base: null, ink: null };
    const out = renderScene(scene, cache, make, 2);
    expect([out.width, out.height]).toEqual([200, 100]);
    expect(drawnOn(out)).toEqual([cache.base, cache.ink]);
  });

  it("composes a layer it was left, and repaints one that was emptied", () => {
    // Bug: every drawing repainting both, or an emptied slot composed as nothing.
    const { make } = recordingCanvases();
    const cache: LayerCache = { base: null, ink: null };
    renderScene(scene, cache, make, 1);
    const { base, ink } = cache;
    cache.base = null;
    renderScene(scene, cache, make, 1);
    expect(cache.ink).toBe(ink);
    expect(cache.base).not.toBe(base);
  });

  it("hands an image op the raster's own pixels", () => {
    // Bug: the fade stretched from an empty canvas.
    const { make, drawnOn } = recordingCanvases();
    const faded: InkScene = {
      ...scene,
      layers: { ...createOpList().layers, fade: [{ t: "image", image: "fade", tile: false, alpha: 1 }] },
    };
    const out = renderScene(faded, { base: null, ink: null }, make, 1);
    const fade: CanvasLike = drawnOn(out)[2];
    expect((fade as unknown as { pixels: number[] }).pixels).toEqual(Array.from(picture.rgba));
  });
});
