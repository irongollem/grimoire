// Offline map renderer — produces a full-resolution OffscreenCanvas composite
// from a DungeonMap and its already-loaded TilePackRuntimes.
//
// bakeMap()       → WebP Blob (Atlas upload / Save to Atlas)
// bakeMapAsPng()  → PNG Blob  (client-side Download)
//
// Mirrors the render logic in CartographerEditorView but without viewport/zoom
// dependencies: cells are drawn at 1:1 scale (BASE_TILE_SIZE px per cell), and
// coarser only where a map that big would not fit (`bakePxPerCell`).

import { canvasMeasure, fitLabel, labelFont, labelRoom, LABEL_SMALLEST } from "./annotationFit";
import { BASE_TILE_SIZE, type PackCategory } from "../public/lib/packSchema";
import { drawMapContent, offscreenMakeCanvas } from "./drawMap";
import { isShownToPlayers, paintLineLabels } from "./lineLabel";
import type { MapPass } from "../public/lib/drawFrame";
import { fitStyleInputCanvas, type AspectPadGeometry, type StyleImageProvider } from "../public/lib/styleFit";
import type { TilePackRuntime } from "./packLoader";
import type { CellKey, DungeonMap } from "@/types/dungeonMap.types";
import { encodeWebp } from "@/lib/webpEncode";
import { groundBounds } from "./groundRegions";
import { dressingCellBounds, type CellBounds, type DressingCatalog } from "./dressing";

export interface BakeOptions {
  /** Cells of black padding around the painted extent. Default: 3. */
  paddingCells?: number;
  /**
   * Skip the opaque `#000` ground fill so a cell with no floor stays alpha 0
   * — the Drawing layer (epic #884) sits over a Picture, which must show
   * through wherever nothing is painted. Wall-joint fill (the pack palette)
   * is unaffected: that paints per-cell where a joint is actually drawn, not
   * the whole canvas, so it stays opaque even in transparent mode. Default
   * false — the PNG download and the AI-styler input both want an opaque
   * backing, same as before.
   */
  transparent?: boolean;
  /**
   * Which part of the map to bake: `ground` (floor, shadows, rock) or
   * `standing` (props, walls, glyphs, labels). Both come out the same size and
   * at the same origin and padding, so one calibration fits both. Default
   * `all`, the whole map in one image.
   */
  pass?: MapPass;
  /**
   * Leave out what the live battle map draws itself (#1073): the objects and Dressing that sway and the leaf of
   * every door whose art it can reproduce (`doorLeafArt`), for the standing image that
   * rides under the live layer. Default false: every other surface shows the full standing image.
   */
  omitLive?: boolean;
  /**
   * A box of cells the bake must also cover, inclusive. A site's Picture is bigger than a Drawing of a few
   * hidden walls, and the Drawing layer's image is the frame the grid, fog and tokens play in, so publish passes the
   * Picture's box here and the frame can never be smaller than the picture it sits over.
   */
  cover?: CellBounds | null;
}

export const DEFAULT_BAKE_PADDING_CELLS = 3;

/**
 * The most pixels a bake may have: iOS Safari's canvas limit. It holds on every device, not only on an iPhone:
 * a map published from a desktop is read on phones.
 */
export const MAX_BAKE_PIXELS = 4096 * 4096;
/** The longest edge a WebP image can have. */
const MAX_BAKE_EDGE_PX = 16383;
const PX_PER_CELL_STEP = 8;

/**
 * Pixels per cell for a bake of `cols` by `rows` cells (padding included): `BASE_TILE_SIZE` whenever that fits,
 * else the largest multiple of 8 that does. Everything that reads a baked image places it in cells, so nothing
 * downstream needs to know which was used.
 */
export function bakePxPerCell(cols: number, rows: number): number {
  const fits = Math.min(Math.sqrt(MAX_BAKE_PIXELS / (cols * rows)), MAX_BAKE_EDGE_PX / Math.max(cols, rows));
  if (fits >= BASE_TILE_SIZE) return BASE_TILE_SIZE;
  return Math.max(PX_PER_CELL_STEP, Math.floor(fits / PX_PER_CELL_STEP) * PX_PER_CELL_STEP);
}

/**
 * Computes the dimensions (in cells) the bake will produce for a given map.
 * Useful for downstream consumers like VTT grid calibration that need to know
 * the cell count without re-rasterising the map.
 *
 * Also returns the map cell that the baked image's cell (0,0) corresponds to
 * — what a `GridCalibration` stores as `origin_cell_x/y`
 * (`src/types/location.types.ts`). That is the *padded* corner, not the
 * painted bounding box's own min: the bake insets the drawing by
 * `paddingCells` on every side, so the image starts that many cells before
 * the first painted one.
 *
 * Deliberately returned already-padded rather than as a raw `minX`/`minY` the
 * caller subtracts from: `paddingCells` is a parameter, so a caller doing its
 * own subtraction with the default constant is correct only for as long as
 * nobody passes a different one.
 */
export function computeBakedDimensions(
  map: DungeonMap,
  dressing: DressingCatalog,
  paddingCells: number = DEFAULT_BAKE_PADDING_CELLS,
  cover: CellBounds | null = null,
): { cols: number; rows: number; originCellX: number; originCellY: number } {
  const { minX, minY, maxX, maxY } = paintedExtent(map, dressing, cover);
  return {
    cols: maxX - minX + 1 + paddingCells * 2,
    rows: maxY - minY + 1 + paddingCells * 2,
    originCellX: minX - paddingCells,
    originCellY: minY - paddingCells,
  };
}

/**
 * The painted bounding box in cells. One helper for both the dimensions and
 * the raster, because they must agree: a Dressing prop counts by every cell
 * its rotated footprint reaches, not by its anchor, so a table at the edge
 * is never cut off.
 */
function paintedExtent(map: DungeonMap, dressing: DressingCatalog, cover: CellBounds | null = null): { minX: number; minY: number; maxX: number; maxY: number } {
  const layers = map.layers;
  const allKeys = [
    ...Object.keys(layers.floor),
    ...Object.keys(layers.solidBlock),
    ...Object.keys(layers.object),
    ...Object.keys(layers.annotation),
  ];
  let minX = 0, minY = 0, maxX = 0, maxY = 0;
  let any = false;
  const include = (x: number, y: number, x2 = x, y2 = y): void => {
    if (!any || x < minX) minX = x;
    if (!any || y < minY) minY = y;
    if (!any || x2 > maxX) maxX = x2;
    if (!any || y2 > maxY) maxY = y2;
    any = true;
  };
  for (const k of allKeys) {
    const [xs, ys] = k.split(",");
    include(Number(xs), Number(ys));
  }
  for (const region of Object.values(layers.ground)) {
    const box = groundBounds(region);
    if (box) include(Math.floor(box.minX), Math.floor(box.minY), Math.ceil(box.maxX) - 1, Math.ceil(box.maxY) - 1);
  }
  for (const placement of Object.values(layers.dressing)) {
    const b = dressingCellBounds(placement, dressing);
    include(b.minX, b.minY, b.maxX, b.maxY);
  }
  // A visible wall can stand away from any floor, and a drawing of only walls or lights has no floor at all: both
  // count, or the frame collapses to the 7-cell default and the wall is clipped out of the bake. A wall lying
  // exactly on a grid line still occupies the row it borders, so it never spans less than one cell.
  for (const w of Object.values(layers.walls)) {
    const x0 = Math.floor(Math.min(w.a[0], w.b[0]));
    const y0 = Math.floor(Math.min(w.a[1], w.b[1]));
    include(x0, y0, Math.max(Math.ceil(Math.max(w.a[0], w.b[0])) - 1, x0), Math.max(Math.ceil(Math.max(w.a[1], w.b[1])) - 1, y0));
  }
  for (const l of Object.values(layers.lights)) include(Math.floor(l.x), Math.floor(l.y));
  // Only a label the players are shown: a hidden one must not move the picture's edge or its origin (#1465).
  for (const label of Object.values(layers.labels)) {
    if (!isShownToPlayers(label)) continue;
    for (const [x, y] of label.path) include(Math.floor(x), Math.floor(y));
  }
  if (cover) include(cover.minX, cover.minY, cover.maxX, cover.maxY);
  return { minX, minY, maxX, maxY };
}

// ── Internal helpers ───────────────────────────────────────────────────────

function renderToCanvas(
  map: DungeonMap,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  paddingCells: number,
  glyphs: Record<CellKey, PackCategory> = {},
  transparent: boolean = false,
  pass: MapPass = "all",
  omitLive: boolean = false,
  cover: CellBounds | null = null,
  maxPxPerCell: number = BASE_TILE_SIZE,
): OffscreenCanvas {
  const layers = map.layers;

  const { minX, minY, maxX, maxY } = paintedExtent(map, dressing, cover);

  const cols = maxX - minX + 1 + paddingCells * 2;
  const rows = maxY - minY + 1 + paddingCells * 2;
  const ts = Math.min(maxPxPerCell, bakePxPerCell(cols, rows));
  const canvas = new OffscreenCanvas(cols * ts, rows * ts);
  const ctx = canvas.getContext("2d")!;
  if (!transparent) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, cols * ts, rows * ts);
  }

  // Pack content is drawn by the module the live editor shares (drawMap.ts),
  // so the two cannot drift again. The resolver has NO fallback runtime on
  // purpose: a bake must not draw a map in a pack it was not painted with, so
  // a cell whose pack is not loaded is skipped rather than redrawn in another.
  drawMapContent({
    ctx,
    tilePx: ts,
    origin: { x: (minX - paddingCells) * ts, y: (minY - paddingCells) * ts },
    bounds: { minX, minY, maxX, maxY },
    layers,
    runtime: (packId) => runtimes.get(packId) ?? null,
    defaultPackId: null,
    glyphs,
    // There is no "currently active pack" once baking runs headless, so
    // glyphs draw against the map's own persisted default pack.
    glyphPackId: map.default_pack_id,
    dressing,
    lights: true,
    shadows: true,
    makeCanvas: offscreenMakeCanvas(),
    pass,
    omitLive,
  });

  const dx = (cx: number) => (cx - minX + paddingCells) * ts;
  const dy = (cy: number) => (cy - minY + paddingCells) * ts;

  // Annotation layer: labels stand on the map, so the ground image has none.
  if (pass === "ground") return canvas;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const measure = canvasMeasure(ctx);
  for (const [k, ann] of Object.entries(layers.annotation)) {
    if (!ann.text) continue;
    const [xs, ys] = k.split(",");
    const x = Number(xs), y = Number(ys);
    const px = dx(x), py = dy(y);
    // A label a DM typed that no size fits is squeezed into the square at the smallest one.
    ctx.font = labelFont(fitLabel(measure, ann.text, ts) ?? ts * LABEL_SMALLEST);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(ann.text, px + ts / 2 + 1, py + ts / 2 + 1, labelRoom(ts));
    ctx.fillStyle = "rgba(255,240,180,0.95)";
    ctx.fillText(ann.text, px + ts / 2, py + ts / 2, labelRoom(ts));
  }
  // Every baked picture may reach a player, so this audience is not an option.
  paintLineLabels(ctx, layers.labels, ([x, y]) => [dx(x), dy(y)], ts, "players", { x0: 0, y0: 0, x1: cols * ts, y1: rows * ts });

  return canvas;
}

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Bake several images of one map (the passes of a publish) to WebP Blobs that all have the same pixels per cell, so
 * they stay the same size. An image over the upload cap is re-encoded at a lower quality, and if it is still over,
 * the whole set is baked again one step coarser. They are baked one after another: each holds a full-size canvas.
 * `glyphs` is the resolved trap/feature hazard glyph map (#804), see cartographer/lib/glyphs.ts.
 */
export async function bakeMaps(
  map: DungeonMap,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  images: readonly BakeOptions[],
  glyphs: Record<CellKey, PackCategory> = {},
): Promise<Blob[]> {
  let maxPxPerCell: number = BASE_TILE_SIZE;
  for (;;) {
    const blobs: Blob[] = [];
    let pxPerCell = maxPxPerCell;
    for (const options of images) {
      const paddingCells = options.paddingCells ?? DEFAULT_BAKE_PADDING_CELLS;
      const { cols, rows } = computeBakedDimensions(map, dressing, paddingCells, options.cover ?? null);
      pxPerCell = Math.min(maxPxPerCell, bakePxPerCell(cols, rows));
      const canvas = renderToCanvas(map, runtimes, dressing, paddingCells, glyphs, options.transparent ?? false, options.pass ?? "all", options.omitLive ?? false, options.cover ?? null, pxPerCell);
      let blob = await encodeWebp(canvas, 0.9);
      if (blob.size > MAX_BYTES) blob = await encodeWebp(canvas, 0.75);
      if (blob.size > MAX_BYTES) break;
      blobs.push(blob);
    }
    if (blobs.length === images.length) return blobs;
    if (pxPerCell <= PX_PER_CELL_STEP) {
      throw new Error("Map too large to publish. Crop more aggressively or split into sections.");
    }
    maxPxPerCell = pxPerCell - PX_PER_CELL_STEP;
  }
}

/** Bake a map to one WebP Blob suitable for Atlas upload. */
export async function bakeMap(
  map: DungeonMap,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  options: BakeOptions = {},
  glyphs: Record<CellKey, PackCategory> = {},
): Promise<Blob> {
  const [blob] = await bakeMaps(map, runtimes, dressing, [options], glyphs);
  return blob;
}

/** Bake a map to a PNG Blob for client-side download. */
export async function bakeMapAsPng(
  map: DungeonMap,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  options: BakeOptions = {},
  glyphs: Record<CellKey, PackCategory> = {},
): Promise<Blob> {
  const canvas = renderToCanvas(map, runtimes, dressing, options.paddingCells ?? 3, glyphs);
  return canvas.convertToBlob({ type: "image/png" });
}

/**
 * Bake a map to a PNG Blob sized for AI image input — fitted to the
 * resolved provider's accepted aspect window and pixel budget
 * (`fitStyleInputCanvas`), so the geometry it returns describes whatever
 * comes back with no further measurement needed.
 */
export async function bakeMapForAI(
  map: DungeonMap,
  runtimes: Map<string, TilePackRuntime>,
  dressing: DressingCatalog,
  options: BakeOptions = {},
  glyphs: Record<CellKey, PackCategory> = {},
  provider: StyleImageProvider = "openai",
): Promise<{ blob: Blob; geometry: AspectPadGeometry; size: { width: number; height: number } }> {
  const paddingCells = options.paddingCells ?? 3;
  const canvas = renderToCanvas(map, runtimes, dressing, paddingCells, glyphs);
  const dims = computeBakedDimensions(map, dressing, paddingCells);
  const { canvas: fitted, geometry, size } = fitStyleInputCanvas(canvas, dims.cols, provider);
  const blob = await fitted.convertToBlob({ type: "image/png" });
  return { blob, geometry, size };
}
