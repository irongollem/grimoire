import { afterEach, describe, expect, it, vi } from "vitest";
import { cropBack, drifted, fitPaintInput, type Crop } from "@/mapwright/lib/paint/fit";

/** Records what is painted on it, and weighs `bytesPerPixel` as a PNG. */
let bytesPerPixel = 1;
const fills: unknown[] = [];
class FakeCanvas {
  constructor(
    public width = 0,
    public height = 0,
  ) {
    this.width = Math.floor(width);
    this.height = Math.floor(height);
  }
  getContext() {
    return {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      set fillStyle(value: unknown) {
        fills.push(value);
      },
      getImageData: () => ({ data: [201, 190, 160, 255] }),
    };
  }
  async convertToBlob() {
    return { size: this.width * this.height * bytesPerPixel } as Blob;
  }
}

function stubCanvas() {
  vi.stubGlobal("OffscreenCanvas", FakeCanvas);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 3200, height: 2262, close: vi.fn() }));
}

/** Where a sheet pixel ends up after being sent, painted at `result` and cut back. */
function roundTrip(point: [number, number], crop: Crop, result: { width: number; height: number }) {
  const draw = vi.fn();
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ drawImage: draw }) }) });
  cropBack(result as ImageBitmap, crop, 3200, 2262);
  const [, sx, sy, sw, sh, , , dw, dh] = draw.mock.calls[0] as number[];
  // The painting is the sent picture scaled, so the point sits at these fractions of it.
  const px = (crop.x + (point[0] / 3200) * crop.w) * result.width;
  const py = (crop.y + (point[1] / 2262) * crop.h) * result.height;
  return [((px - sx) / sw) * dw, ((py - sy) / sh) * dh];
}

afterEach(() => {
  vi.unstubAllGlobals();
  bytesPerPixel = 1;
  fills.length = 0;
});

describe("fitPaintInput and cropBack", () => {
  it.each([
    [1536, 1024],
    [3072, 2048],
  ])("puts a sheet pixel back where it was from a %ix%i result of a padded send", async (width, height) => {
    // Bug: a crop in pixels of the sent picture, or one that forgets the padding.
    stubCanvas();
    const { crop } = await fitPaintInput(new Blob(), "gemini");
    expect(crop.x).toBeGreaterThan(0.02);
    const [x, y] = roundTrip([2900, 400], crop, { width, height });
    expect(Math.abs(x - 2900)).toBeLessThan(1);
    expect(Math.abs(y - 400)).toBeLessThan(1);
  });

  it("sends OpenAI the whole sheet at the full budget, unpadded", async () => {
    stubCanvas();
    const fit = await fitPaintInput(new Blob(), "openai");
    expect(fit.sent).toEqual({ width: 2272, height: 1600 });
    expect(fit.crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it("pads with the sheet's corner colour", async () => {
    // Bug: the styler's black default, which the model paints as scenery.
    stubCanvas();
    await fitPaintInput(new Blob(), "gemini");
    expect(fills).toContain("rgb(201, 190, 160)");
  });

  it("fits again smaller when the PNG is too heavy to send", async () => {
    // Bug: a heavy sheet refused by style-map's size cap.
    stubCanvas();
    bytesPerPixel = 3;
    const { sent } = await fitPaintInput(new Blob(), "openai");
    expect(sent.width * sent.height).toBeLessThan(2272 * 1600 * 0.71);
    expect(sent.width * sent.height).toBeGreaterThan(655_360);
  });
});

describe("drifted", () => {
  const sent = { width: 2000, height: 1000 };
  it.each([
    [2030, false],
    [1970, false],
    [2050, true],
    [1950, true],
  ])("says a %i wide result of a 2000 wide send drifted: %s", (width, expected) => {
    expect(drifted({ width, height: 1000 }, sent)).toBe(expected);
  });
});
