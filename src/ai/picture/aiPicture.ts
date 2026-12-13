/*
 * The geometry of an AI picture action (#1176 story 10). Pure: no canvas, no network.
 *
 * The server takes one of three oblongs. The client downsizes the picture so its long edge is at most
 * MAX_SEND_EDGE and names the nearest oblong. Extending to the page edge instead pads the picture onto a
 * transparent canvas of a chosen oblong, the picture kept away from the edge it grows toward, and sends a
 * mask whose transparent pixels are the padding.
 */

export type AiSize = "1024x1024" | "1536x1024" | "1024x1536";
export type PageEdge = "top" | "right" | "bottom" | "left";

export const AI_SIZES: readonly { size: AiSize; width: number; height: number }[] = [
  { size: "1024x1024", width: 1024, height: 1024 },
  { size: "1536x1024", width: 1536, height: 1024 },
  { size: "1024x1536", width: 1024, height: 1536 },
];

/** Long edge a picture is sent at: the largest oblong's. */
export const MAX_SEND_EDGE = 1536;

export interface Box { x: number; y: number; width: number; height: number }

/** The oblong whose shape is nearest the picture's, comparing ratios on a log scale so 2:1 and 1:2 weigh alike. */
export function nearestAiSize(width: number, height: number): AiSize {
  const ratio = Math.log(width / height);
  let best = AI_SIZES[0];
  for (const candidate of AI_SIZES) {
    if (Math.abs(Math.log(candidate.width / candidate.height) - ratio) < Math.abs(Math.log(best.width / best.height) - ratio)) best = candidate;
  }
  return best.size;
}

/** The size a picture is drawn at to be sent: its own shape, long edge capped at `maxEdge`. */
export function sendDimensions(natural: { width: number; height: number }, maxEdge: number = MAX_SEND_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(natural.width, natural.height));
  return { width: Math.max(1, Math.round(natural.width * scale)), height: Math.max(1, Math.round(natural.height * scale)) };
}

export function dimensionsOf(size: AiSize): { width: number; height: number } {
  const found = AI_SIZES.find((s) => s.size === size);
  if (!found) throw new Error(`Unknown size ${size}`);
  return { width: found.width, height: found.height };
}

export interface ExtendLayout {
  size: AiSize;
  /** The canvas sent: the picture on a transparent field. */
  canvas: { width: number; height: number };
  /** Where the picture sits on it; everything outside is the margin to invent. */
  picture: Box;
}

/**
 * Where a picture goes to grow toward a page edge, or null when it already fills the shape that edge needs
 * (a picture wider than 3:2 cannot grow sideways, one taller than 2:3 cannot grow up or down).
 * Sideways grows into the landscape oblong with the picture the full height; up or down into the portrait one
 * with the picture the full width. The picture sits on the side away from the edge.
 */
export function extendLayout(natural: { width: number; height: number }, edge: PageEdge): ExtendLayout | null {
  const aspect = natural.width / natural.height;
  const sideways = edge === "left" || edge === "right";
  const size: AiSize = sideways ? "1536x1024" : "1024x1536";
  const canvas = dimensionsOf(size);
  const width = sideways ? Math.round(canvas.height * aspect) : canvas.width;
  const height = sideways ? canvas.height : Math.round(canvas.width / aspect);
  // Under 4 px of margin is nothing to paint.
  if (sideways ? canvas.width - width < 4 : canvas.height - height < 4) return null;
  const x = edge === "right" ? 0 : edge === "left" ? canvas.width - width : 0;
  const y = edge === "bottom" ? 0 : edge === "top" ? canvas.height - height : 0;
  return { size, canvas, picture: { x, y, width, height } };
}

export interface RefineLayout {
  size: AiSize;
  /** The canvas sent: the oblong's shape, its long edge at the edge asked for. */
  canvas: { width: number; height: number };
  /** Where the whole picture sits on it, centred; outside it is padding the result is cropped back from. */
  picture: Box;
}

/**
 * Where a picture goes to be refined (#278). The model answers in one of three oblongs whatever shape it is
 * sent, so a 4:3 picture sent as it is came back 3:2, squashed or reframed. Instead it is letterboxed: fitted
 * whole into the nearest oblong, centred, so the result can be cropped back to exactly the picture's shape.
 * Under 4 px of padding is nothing, and the picture then fills the canvas.
 */
export function refineLayout(natural: { width: number; height: number }, maxEdge: number = MAX_SEND_EDGE): RefineLayout {
  const size = nearestAiSize(natural.width, natural.height);
  const oblong = dimensionsOf(size);
  const k = maxEdge / Math.max(oblong.width, oblong.height);
  const canvas = { width: Math.round(oblong.width * k), height: Math.round(oblong.height * k) };
  const fit = Math.min(canvas.width / natural.width, canvas.height / natural.height);
  let width = Math.round(natural.width * fit);
  let height = Math.round(natural.height * fit);
  if (canvas.width - width < 4 && canvas.height - height < 4) {
    width = canvas.width;
    height = canvas.height;
  }
  const x = Math.floor((canvas.width - width) / 2);
  const y = Math.floor((canvas.height - height) / 2);
  return { size, canvas, picture: { x, y, width, height } };
}

/** Whether a refine layout has padding to crop away, which also means a mask must keep the padding. */
export function isLetterboxed(layout: RefineLayout): boolean {
  return layout.picture.width !== layout.canvas.width || layout.picture.height !== layout.canvas.height;
}
