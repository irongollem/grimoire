/*
 * The bare plate as the image model takes it, and the painting cut back to the sheet (#1456, M3d). The crop is held
 * as fractions of the sent picture, so a result of any size (Gemini picks its own) lands the same way.
 */
import { fitStyleInputCanvas, type StyleImageProvider } from "@/cartographer/public/lib/styleFit";
import { STYLE_PIXEL_BUDGET } from "@edge-shared/imageSize.ts";

/** `style-map` refuses a longer `image_b64`. */
const MAX_B64_CHARS = 12_000_000;
/** The second try's share of the pixel budget, when the first is too heavy to send. The price does not change. */
const SMALLER = 0.7;

/** Where the sheet sits in the sent picture, as fractions of it. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  width: number;
  height: number;
}

export async function fitPaintInput(bare: Blob, provider: StyleImageProvider): Promise<{ png: Blob; crop: Crop; sent: Size }> {
  const bitmap = await createImageBitmap(bare);
  const source = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = source.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  // Any padding takes the sheet's own ground colour: the model paints a black border as scenery.
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;

  async function fit(budget: number) {
    const { canvas, geometry, size } = fitStyleInputCanvas(source, 1, provider, `rgb(${r}, ${g}, ${b})`, budget);
    const png = await canvas.convertToBlob({ type: "image/png" });
    // A canvas takes whole pixels, so the padded one is the geometry's sizes rounded down.
    const width = Math.floor(geometry.effWidth);
    const height = Math.floor(geometry.effHeight);
    const crop = { x: geometry.offsetX / width, y: geometry.offsetY / height, w: source.width / width, h: source.height / height };
    return { png, crop, sent: size };
  }

  const full = await fit(STYLE_PIXEL_BUDGET);
  const chars = Math.ceil(full.png.size / 3) * 4;
  return chars > MAX_B64_CHARS ? fit(STYLE_PIXEL_BUDGET * SMALLER) : full;
}

/** The sheet's part of the painting, stretched to the sheet's size. */
export function cropBack(painting: ImageBitmap, crop: Crop, width: number, height: number): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  ctx.drawImage(
    painting,
    crop.x * painting.width,
    crop.y * painting.height,
    crop.w * painting.width,
    crop.h * painting.height,
    0,
    0,
    width,
    height,
  );
  return canvas;
}

/** The picture came back more than 2% off the shape that was sent, so the pins may not sit where they did. */
export function drifted(result: Size, sent: Size): boolean {
  const ratio = result.width / result.height / (sent.width / sent.height);
  return ratio < 0.98 || ratio > 1.02;
}

/** The painting cut back to the sheet with the lettering plate over it; the plate's size is the sheet's. */
export async function layBack(painting: Blob, lettering: Blob, crop: Crop, sent: Size): Promise<{ canvas: HTMLCanvasElement; drifted: boolean }> {
  const [painted, plate] = await Promise.all([createImageBitmap(painting), createImageBitmap(lettering)]);
  try {
    const canvas = cropBack(painted, crop, plate.width, plate.height);
    canvas.getContext("2d")!.drawImage(plate, 0, 0);
    return { canvas, drifted: drifted(painted, sent) };
  } finally {
    painted.close();
    plate.close();
  }
}
