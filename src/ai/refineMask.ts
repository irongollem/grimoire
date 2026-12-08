/**
 * The mask a Refine request sends (#278). The DM paints on the picture at its natural size; the model
 * repaints where the mask is TRANSPARENT and the mask must be the same pixel size as the picture that is sent,
 * which `preparePicture` may have shrunk. So the painted pixels are scaled to the sent size and punched out of
 * an opaque field.
 */

export interface BrushLayer {
  /** RGBA at the picture's natural size; alpha above 0 means painted. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RefineSelection {
  brush: BrushLayer;
}

/** Whether the DM painted anything. No painted area means no mask, and the model may change anything. */
export function hasPaintedArea(selection: RefineSelection | null | undefined): selection is RefineSelection {
  return !!selection && selection.brush.data.some((v, i) => i % 4 === 3 && v > 0);
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  return { canvas, ctx };
}

/** A PNG the size of the sent picture: opaque everywhere except where the DM painted, which is transparent. */
export async function buildRefineMask(brush: BrushLayer, sent: { width: number; height: number }): Promise<Blob> {
  const layer = canvasOf(brush.width, brush.height);
  layer.ctx.putImageData(new ImageData(new Uint8ClampedArray(brush.data), brush.width, brush.height), 0, 0);

  const mask = canvasOf(sent.width, sent.height);
  mask.ctx.fillStyle = "#000";
  mask.ctx.fillRect(0, 0, sent.width, sent.height);
  mask.ctx.globalCompositeOperation = "destination-out";
  mask.ctx.drawImage(layer.canvas, 0, 0, sent.width, sent.height);

  return new Promise((resolve, reject) => {
    mask.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The mask could not be prepared."))), "image/png");
  });
}
