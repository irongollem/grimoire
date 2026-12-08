/**
 * The canvas half of a Refine request (#278). The geometry is `refineLayout` in aiPicture.ts; this only paints it.
 *
 * The picture is letterboxed onto the oblong the model answers in, so the result can be cropped back to the
 * picture's own shape. The model repaints where the mask is TRANSPARENT, and the mask must be the canvas's pixel
 * size. So a mask keeps the padding opaque (nothing is invented there that is not cropped away) and is clear
 * where the change may go: under the DM's paint, or over the whole picture when nothing was painted.
 */
import { MAX_SEND_EDGE, isLetterboxed, refineLayout, type RefineLayout } from "@/scriptorium/illuminator/lib/aiPicture";
import { MAX_PNG_BYTES, encodeKeepingMark } from "@/scriptorium/illuminator/lib/aiPictureCanvas";

export interface BrushLayer {
  /** RGBA at the picture's natural size; alpha above 0 means painted. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RefineSelection {
  brush: BrushLayer;
}

/** Whether the DM painted anything. Nothing painted means the change may go anywhere in the picture. */
export function hasPaintedArea(selection: RefineSelection | null | undefined): selection is RefineSelection {
  return !!selection && selection.brush.data.some((v, i) => i % 4 === 3 && v > 0);
}

export interface PreparedRefine {
  image: Blob;
  /** Null only when the picture fills the canvas and nothing was painted: then the whole canvas may change. */
  mask: Blob | null;
  layout: RefineLayout;
}

type Source = HTMLImageElement | ImageBitmap;

function sizeOf(source: Source): { width: number; height: number } {
  return source instanceof HTMLImageElement ? { width: source.naturalWidth, height: source.naturalHeight } : source;
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  return { canvas, ctx };
}

function toPng(canvas: HTMLCanvasElement, failure: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(failure))), "image/png");
  });
}

function buildMask(brush: BrushLayer | null, layout: RefineLayout): Promise<Blob> | null {
  if (!brush && !isLetterboxed(layout)) return null;
  const { x, y, width, height } = layout.picture;
  const mask = canvasOf(layout.canvas.width, layout.canvas.height);
  mask.ctx.fillStyle = "#000";
  mask.ctx.fillRect(0, 0, layout.canvas.width, layout.canvas.height);
  if (brush) {
    const layer = canvasOf(brush.width, brush.height);
    layer.ctx.putImageData(new ImageData(new Uint8ClampedArray(brush.data), brush.width, brush.height), 0, 0);
    mask.ctx.globalCompositeOperation = "destination-out";
    mask.ctx.drawImage(layer.canvas, x, y, width, height);
  } else {
    mask.ctx.clearRect(x, y, width, height);
  }
  return toPng(mask.canvas, "The mask could not be prepared.");
}

/** The picture letterboxed onto its oblong as a PNG, with its mask; shrunk and retried when the bytes are too many. */
export async function prepareRefine(source: Source, brush: BrushLayer | null): Promise<PreparedRefine> {
  const natural = sizeOf(source);
  for (const edge of [MAX_SEND_EDGE, 1280, 1024, 768]) {
    const layout = refineLayout(natural, edge);
    const { canvas, ctx } = canvasOf(layout.canvas.width, layout.canvas.height);
    const { x, y, width, height } = layout.picture;
    ctx.drawImage(source, x, y, width, height);
    const image = await toPng(canvas, "The picture could not be prepared.");
    if (image.size > MAX_PNG_BYTES) continue;
    return { image, mask: await buildMask(brush, layout), layout };
  }
  throw new Error("This picture is too large to send.");
}

/** The model's result cropped back to the picture's own region, keeping the AI mark; unchanged when there is no padding. */
export async function cropToPicture(result: Blob, layout: RefineLayout): Promise<Blob> {
  if (!isLetterboxed(layout)) return result;
  const bitmap = await createImageBitmap(result);
  // The model answers at the oblong's full size, which may be larger than the canvas that was sent.
  const scale = bitmap.width / layout.canvas.width;
  const { x, y, width, height } = layout.picture;
  const out = canvasOf(Math.round(width * scale), Math.round(height * scale));
  out.ctx.drawImage(bitmap, x * scale, y * scale, width * scale, height * scale, 0, 0, out.canvas.width, out.canvas.height);
  bitmap.close();
  return encodeKeepingMark(out.canvas, result);
}
