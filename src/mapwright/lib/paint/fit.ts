/*
 * The bare plate as the image model takes it, and the painting cut back to the sheet (#1456, M3d). The crop is held
 * as fractions of the sent picture, so a result of any size (Gemini picks its own) lands the same way.
 */
import { fitStyleInputCanvas, type StyleImageProvider } from "@/cartographer/public/lib/styleFit";
import type { NameLight } from "@/mapwright/lib/ink/nameLight";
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

/** How soft the painting is where it lights a name, as a share of the light's reach: it takes the colour of the ground, not its detail. */
const SOFTEN = 2;

function sheetCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  return [canvas, ctx];
}

/*
 * A blurred, lightened copy of the painting, shown close round the letters only, so the light under a name takes the
 * colour of the sea, wood or field it lies on. No `ctx.filter`: WebKit has none. The painting is softened by drawing
 * it small and back, and the letters by taking their shadow alone, drawn from off the canvas.
 */
function lightUnder(painted: HTMLCanvasElement, letters: ImageBitmap, light: NameLight): HTMLCanvasElement {
  const { width, height } = painted;
  let soft = painted;
  const small = width / (light.reach * SOFTEN);
  // By halves, or a big step down samples a few pixels and speckles.
  while (soft.width > small) {
    const [next, ctx] = sheetCanvas(Math.max(1, Math.round(soft.width / 2)), Math.max(1, Math.round(soft.height / 2)));
    ctx.drawImage(soft, 0, 0, next.width, next.height);
    soft = next;
  }
  const [mask, ctx] = sheetCanvas(width, height);
  ctx.shadowColor = "#000";
  // A shadow's blur is twice its spread.
  ctx.shadowBlur = 2 * light.reach;
  ctx.shadowOffsetX = width;
  for (let pass = 0; pass < light.passes; pass++) ctx.drawImage(letters, -width, 0);
  ctx.shadowColor = "transparent";
  ctx.globalCompositeOperation = "source-in";
  const [tinted, tint] = sheetCanvas(width, height);
  tint.imageSmoothingQuality = "high";
  tint.drawImage(soft, 0, 0, width, height);
  tint.fillStyle = `rgba(${light.paper.join(",")},${light.lift})`;
  tint.fillRect(0, 0, width, height);
  ctx.drawImage(tinted, 0, 0);
  return mask;
}

/** The painting cut back to the sheet, lit under the names, with the lettering plate over it; the plate's size is the sheet's. */
export async function layBack(
  painting: Blob,
  lettering: Blob,
  light: NameLight,
  crop: Crop,
  sent: Size,
): Promise<{ canvas: HTMLCanvasElement; drifted: boolean }> {
  const [painted, plate, letters] = await Promise.all([createImageBitmap(painting), createImageBitmap(lettering), createImageBitmap(light.letters)]);
  try {
    const canvas = cropBack(painted, crop, plate.width, plate.height);
    const under = lightUnder(canvas, letters, light);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(under, 0, 0);
    ctx.drawImage(plate, 0, 0);
    return { canvas, drifted: drifted(painted, sent) };
  } finally {
    painted.close();
    plate.close();
    letters.close();
  }
}
