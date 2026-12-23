import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseStyleImageSize, fitStyleInputCanvas, padToAspect, padToStyleAspect } from "./styleFit";

describe("padToAspect", () => {
  // A square target (targetAspect=1) is the simplest case of this general
  // "pad to any target aspect" primitive.
  it("is a no-op (zero offset, unchanged cell count) when the content already has the target aspect", () => {
    const g = padToAspect(1000, 1000, 20, 1);
    expect(g).toEqual({ effWidth: 1000, effHeight: 1000, offsetX: 0, offsetY: 0, cellsPerImageWidth: 20, originXPct: 0, originYPct: 0 });
  });

  it("centers a wider-than-target render, padding top and bottom", () => {
    // 2000×1000, 20 cells across the 2000px width (100px/cell). Padded to a
    // 2000×2000 square: the content still starts at x=0 (already spans the
    // full width) but is centered vertically, 500px top and bottom.
    const g = padToAspect(2000, 1000, 20, 1);
    expect(g.effWidth).toBe(2000);
    expect(g.effHeight).toBe(2000);
    expect(g.offsetX).toBe(0);
    expect(g.offsetY).toBe(500);
    // The canvas is now wider relative to the unchanged 100px cell size:
    // 2000 / 100 = 20 cells across the width — unchanged, since padding this
    // axis added nothing (it was already the longer side).
    expect(g.cellsPerImageWidth).toBe(20);
    expect(g.originXPct).toBe(0);
    expect(g.originYPct).toBe(0.25);
  });

  it("centers a taller-than-target render, padding left and right, and grows cellsPerImageWidth", () => {
    // 1000×2000, 10 cells across the 1000px width (100px/cell). Padded to a
    // 2000×2000 square: the content is centered horizontally (500px each
    // side), and the SAME 100px cell now has to span the doubled width, so
    // twice as many cells fit across it.
    const g = padToAspect(1000, 2000, 10, 1);
    expect(g.effWidth).toBe(2000);
    expect(g.effHeight).toBe(2000);
    expect(g.offsetX).toBe(500);
    expect(g.offsetY).toBe(0);
    expect(g.cellsPerImageWidth).toBe(20);
    expect(g.originXPct).toBe(0.25);
    expect(g.originYPct).toBe(0);
  });

  it("degrades to the unscaled cell count rather than dividing by zero on a degenerate width", () => {
    const g = padToAspect(0, 0, 12, 1);
    expect(Number.isFinite(g.effWidth) && Number.isFinite(g.effHeight)).toBe(true);
    expect(g.cellsPerImageWidth).toBe(12);
    expect(g.originXPct).toBe(0);
    expect(g.originYPct).toBe(0);
  });

  it("pads to a non-square target aspect, e.g. widening a square render to 16:9", () => {
    // 1000×1000 padded to 16:9 (1.778): height shrinks relative to the now-
    // wider effective canvas, so width is padded instead: eff width =
    // 1000 * 1.778 = 1777.8, height stays 1000.
    const g = padToAspect(1000, 1000, 10, 16 / 9);
    expect(g.effWidth).toBeCloseTo(1777.78, 1);
    expect(g.effHeight).toBe(1000);
    expect(g.offsetY).toBe(0);
    expect(g.offsetX).toBeGreaterThan(0);
  });
});

describe("padToStyleAspect", () => {
  it("leaves an in-range aspect alone", () => {
    const g = padToStyleAspect(1600, 900, 16); // 16:9, well within [1:3, 3:1]
    expect(g.effWidth).toBe(1600);
    expect(g.effHeight).toBe(900);
  });

  it("pads a wider-than-3:1 render up to exactly 3:1", () => {
    const g = padToStyleAspect(3000, 500, 30); // 6:1, twice the allowed 3:1
    expect(g.effWidth).toBe(3000);
    expect(g.effHeight).toBe(1000); // 3000 / 3
  });

  it("pads a taller-than-1:3 render up to exactly 1:3", () => {
    const g = padToStyleAspect(500, 3000, 5); // 1:6, twice as extreme as 1:3
    expect(g.effHeight).toBe(3000);
    expect(g.effWidth).toBe(1000); // 3000 / 3
  });
});

describe("an empty render", () => {
  it("is padded to a usable shape rather than to NaN", () => {
    const g = padToStyleAspect(0, 0, 7);
    expect(Number.isFinite(g.effWidth) && Number.isFinite(g.effHeight)).toBe(true);
    expect(chooseStyleImageSize(0, 0)).toEqual({ width: 1920, height: 1920 });
  });
});

describe("chooseStyleImageSize", () => {
  it("spends the full 2560x1440 budget exactly at 16:9", () => {
    expect(chooseStyleImageSize(1600, 900)).toEqual({ width: 2560, height: 1440 });
  });

  it("spends it at ~1920x1920 for a square render", () => {
    expect(chooseStyleImageSize(1000, 1000)).toEqual({ width: 1920, height: 1920 });
  });

  it("spends it at ~1104x3312 for the 1:3 boundary", () => {
    expect(chooseStyleImageSize(1000, 3000)).toEqual({ width: 1104, height: 3312 });
  });

  it("rounds down rather than up, so the total never exceeds the budget", () => {
    const { width, height } = chooseStyleImageSize(1600, 900);
    expect(width % 16).toBe(0);
    expect(height % 16).toBe(0);
    expect(width * height).toBeLessThanOrEqual(2560 * 1440);
  });
});

describe("a smaller budget", () => {
  it("still gives sides in multiples of 16, within that budget", () => {
    const budget = 2560 * 1440 * 0.7;
    const { width, height } = chooseStyleImageSize(1600, 1131, budget);
    expect(width % 16).toBe(0);
    expect(height % 16).toBe(0);
    expect(width * height).toBeLessThanOrEqual(budget);
    expect(width * height).toBeGreaterThan(budget * 0.97);
  });
});

describe("fitStyleInputCanvas", () => {
  const fills: string[] = [];
  class FakeCanvas {
    constructor(public width: number, public height: number) {}
    getContext() {
      const ctx = { fillStyle: "", fillRect: () => fills.push(ctx.fillStyle), drawImage: () => {} };
      return ctx;
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    fills.length = 0;
  });

  function fit(...args: [fill?: string, budget?: number]) {
    vi.stubGlobal("OffscreenCanvas", FakeCanvas);
    return fitStyleInputCanvas(new FakeCanvas(1600, 900) as unknown as OffscreenCanvas, 16, "openai", ...args);
  }

  it("pads in black at the full budget unless told otherwise", () => {
    expect(fit().size).toEqual({ width: 2560, height: 1440 });
    expect(fills).toEqual(["#000"]);
  });

  it("pads in the given colour and sizes to the given budget", () => {
    const { canvas, size } = fit("#e8dcc0", 1280 * 720);
    expect(size).toEqual({ width: 1280, height: 720 });
    expect([canvas.width, canvas.height]).toEqual([1280, 720]);
    expect(fills).toEqual(["#e8dcc0"]);
  });
});
