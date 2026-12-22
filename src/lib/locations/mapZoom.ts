import type { CellKey } from "@/types/dungeonMap.types";
import type { GridCalibration, Location, MapPin } from "@/types/location.types";
import { cellRectInImageFractions } from "./gridCalibration";
import type { Point, Size } from "./mapPose";
import { buildMapStack, hasAnyMapLayer } from "./mapStack";
import type { MapStack, MapStackSource } from "./mapStack";

/**
 * The descend-into-a-map transition.
 *
 * An atlas is about zoom, so moving from a region's map to a town's map should
 * feel like continuing to zoom rather than like loading a different picture.
 * The illusion is cheap because the eye tracks *velocity*, not pixels: scale the
 * parent toward the pin, and hand over to the child while it is still moving.
 * The child enters slightly enlarged and settles, so the motion never stops at
 * the seam — that overlap is the whole trick, and removing it makes the join
 * read as a cut.
 *
 * Two details keep it honest at high magnification. The parent blurs and
 * desaturates as it grows, which both sells speed and hides the fact that a
 * 2000px JPEG at 7× is mush. And the cross-fade lands where detail is already
 * ambiguous, so the two images are never legible enough to disagree.
 */

/** Total wall-clock of the transition. */
export const ZOOM_DURATION_MS = 900;

/**
 * How far the parent map is magnified before it hands over — and therefore the
 * assumed ratio between the two maps: the child's map depicts roughly the pin's
 * region, so the parent shown at 7× covers about what the child shows at 1×.
 */
export const ZOOM_PARENT_SCALE = 7;

/**
 * The child's scale when the parent is at 1×, derived rather than chosen.
 *
 * This is the constant that makes the illusion hold. If the child's map is the
 * parent's pin region, then a parent displayed at scale `s` matches a child
 * displayed at `s / ZOOM_PARENT_SCALE`. Both layers must move along that one
 * locked trajectory — parent 1→7 while child 1/7→1 on the way in, and the exact
 * reverse on the way out.
 *
 * An earlier version had the child merely overshoot (1.25 → 1) on the way in.
 * That looks fine descending, because the parent's 7× explosion dominates and
 * hides it — but reversed it put the *departing* map at full opacity growing
 * from 1 → 1.25, with nothing to mask it. Rising visibly began by zooming in.
 *
 * The lock survives any easing, as long as both layers share it: for parent
 * `1 + 6·e(t)` the child is `(1 + 6·e(t)) / 7` at every instant, whatever e is.
 * What breaks it is giving the two layers different curves, durations or delays
 * — so their transforms must be timed identically, and only opacity may differ.
 */
export const ZOOM_CHILD_SCALE = 1 / ZOOM_PARENT_SCALE;

/**
 * When the child starts fading in, as a fraction of the total. Deliberately
 * before the parent finishes: an overlap reads as one continuous move, whereas
 * a sequential fade reads as two shots.
 */
export const ZOOM_CROSSFADE_AT = 0.45;

export const ZOOM_PARENT_BLUR_PX = 6;

/**
 * The sizing rules a map image is displayed under, shared by `LocationMap` and
 * the zoom overlay so the two cannot disagree.
 *
 * They must render the image at *identical* size. `LocationMap` caps a compact
 * map's height, so an overlay that only constrained width drew the map
 * full-width and then snapped to the shorter, narrower box the instant the real
 * map took over — a jump at exactly the moment the transition is supposed to be
 * seamless. Two class strings in two files is how that happened; one constant
 * is why it cannot happen again.
 */
export const MAP_IMAGE_SIZING = "block h-auto max-w-full";

/** Height cap for a map rendered in `compact` mode. */
export const MAP_IMAGE_COMPACT_SIZING = "max-h-200";

/**
 * `in` descends into a child's map; `out` rises to the parent's.
 *
 * Ascending is the descent's timeline played backwards rather than a second
 * animation: the map being left grows slightly and fades, while the destination
 * resolves from magnified-and-blurred down to rest. Anything else would make
 * going back feel like a different mechanism from going in.
 */
export type ZoomDirection = "in" | "out";

export interface ZoomPlan {
  direction: ZoomDirection;
  /** The map stack currently on screen. */
  from: MapStack;
  /** The map stack to end on. */
  to: MapStack;
  /**
   * CSS transform-origin, e.g. "42% 68%". Always the child's pin *on the parent
   * map* — the point the two images agree about, and therefore the only anchor
   * that keeps the place still while the scale changes. Shared by both
   * directions, which is what makes them reverses of each other.
   */
  origin: string;
  /** The same point as image fractions, for a filled table, where a map's box is not the frame's. */
  anchor: Point;
  /** The location to select once the motion lands. */
  targetId: string;
  /** How far the parent is magnified at the hand-over, where the child's ground is known (a window). */
  scale?: number;
}

/**
 * Whether a descent can be animated at all.
 *
 * Requires a map layer at both ends — Picture, Drawing, or a blank grid, any
 * of the map stack (#884): with neither end holding one, there is nothing to
 * zoom *into* and the honest thing is an ordinary selection. Battle maps are
 * excluded on both sides — they are tactical encounter art rather than
 * geography, and the Atlas does not show them.
 */
export function canZoomBetween(
  parent: (Pick<Location, "is_battle_map"> & MapStackSource) | null | undefined,
  child: (Pick<Location, "is_battle_map"> & MapStackSource) | null | undefined,
): boolean {
  if (!hasAnyMapLayer(parent) || parent?.is_battle_map) return false;
  if (!hasAnyMapLayer(child) || child?.is_battle_map) return false;
  return true;
}

/** A place on either end of a zoom: what the map stack and the battle-map exclusion read. */
export type ZoomEnd = Pick<Location, "id" | "is_battle_map"> & MapStackSource;
/** The parent end also supplies the pin the zoom anchors on, so it must be a full row's `map_pins`. */
export type ZoomParent = ZoomEnd & Pick<Location, "map_pins">;

/** Pin position as a CSS transform-origin, clamped to the image. */
export function pinOrigin(pin: Pick<MapPin, "x" | "y">): string {
  return `${pct(pin.x)}% ${pct(pin.y)}%`;
}

function pct(fraction: number): number {
  if (!Number.isFinite(fraction)) return 50;
  return Math.min(100, Math.max(0, fraction * 100));
}

/** Centre, used when the parent has no pin for this child to anchor on. */
const CENTRE_ORIGIN = "50% 50%";

/** An origin string (`pinOrigin`, `regionOrigin`) as image fractions, held inside the image. */
function originFraction(origin: string): Point {
  const [x = 50, y = 50] = origin.split(" ").map((part) => pct(Number.parseFloat(part) / 100) / 100);
  return { x, y };
}

/** The child's pin on the parent's map — the anchor both directions share. */
function anchorOrigin(parent: Pick<Location, "map_pins">, childId: string): string {
  const pin = parent.map_pins.find((p) => p.child_location_id === childId);
  return pin ? pinOrigin(pin) : CENTRE_ORIGIN;
}

/**
 * Descending from a parent's map into a child's, or null when the pair cannot
 * be animated. Callers fall back to plain selection on null.
 */
export function planDescent(
  parent: ZoomParent | null | undefined,
  child: ZoomEnd | null | undefined,
  /** Override for descending into a REGION rather than a pin (#868, S6): the
   *  traced shape's own centroid, from `regionOrigin` below, rather than a
   *  pin's point. Falls back to the pin-anchor rule when omitted. */
  origin?: string,
  scale?: number,
): ZoomPlan | null {
  if (!parent || !child || !canZoomBetween(parent, child)) return null;
  const at = origin ?? anchorOrigin(parent, child.id);
  return {
    direction: "in",
    from: buildMapStack(parent),
    to: buildMapStack(child),
    origin: at,
    anchor: originFraction(at),
    targetId: child.id,
    scale,
  };
}

/**
 * The anchor for descending into a space via its traced REGION rather than a
 * pin — "the same zoom a pin gives, drawn as a polygon" (#868, frame 06). The
 * centroid of the region's cell rects, in image-fraction space, averaged
 * cell-by-cell rather than by a bounding-box midpoint so an L-shaped room
 * anchors inside its own footprint instead of in the empty corner its
 * bounding box would include.
 */
export function regionOrigin(
  cells: readonly CellKey[],
  calibration: GridCalibration,
  imageNaturalWidth: number,
  imageNaturalHeight: number,
): string {
  const at = regionCentroid(cells, calibration, imageNaturalWidth, imageNaturalHeight);
  return at ? `${pct(at.x)}% ${pct(at.y)}%` : CENTRE_ORIGIN;
}

/** The same centroid as an image-fraction point, for aiming the map at a room; null for a region with no cells. */
export function regionCentroid(
  cells: readonly CellKey[],
  calibration: GridCalibration,
  imageNaturalWidth: number,
  imageNaturalHeight: number,
): Point | null {
  if (!cells.length) return null;
  let sumX = 0;
  let sumY = 0;
  for (const cell of cells) {
    const rect = cellRectInImageFractions(cell, calibration, imageNaturalWidth, imageNaturalHeight);
    sumX += rect.x + rect.w / 2;
    sumY += rect.y + rect.h / 2;
  }
  return { x: sumX / cells.length, y: sumY / cells.length };
}

/**
 * Rising from a child's map back to its parent's. Same anchor as the descent
 * that would reach this child, so going back retraces the way in rather than
 * pulling out from an arbitrary point.
 */
export function planAscent(
  child: ZoomEnd | null | undefined,
  parent: ZoomParent | null | undefined,
  origin?: string,
  scale?: number,
): ZoomPlan | null {
  if (!child || !parent || !canZoomBetween(parent, child)) return null;
  const at = origin ?? anchorOrigin(parent, child.id);
  return {
    direction: "out",
    from: buildMapStack(child),
    to: buildMapStack(parent),
    origin: at,
    anchor: originFraction(at),
    targetId: parent.id,
    scale,
  };
}

/**
 * Decodes every image layer of a map stack before the animation starts. A
 * cross-fade to an undecoded image flashes white at exactly the moment the
 * eye is following the motion, which is the one frame that must not be
 * wrong. With a Drawing over a Picture (#884), and the Drawing's
 * standing half over it (#1073), every layer paints at once, so each needs
 * to be ready. Resolves either way: a failed preload
 * should degrade to a slightly rougher transition, never to no navigation
 * at all.
 *
 * Resolves to the primary layer's natural size (a blank grid's synthetic one),
 * or null when it could not be read.
 */
export async function preloadStack(stack: MapStack): Promise<Size | null> {
  const urls = [stack.picture?.url, stack.drawing?.url, stack.standing?.url].filter((url): url is string => !!url);
  const sizes = await Promise.all(urls.map(preloadOneImage));
  if (stack.primary) return sizes[urls.indexOf(stack.primary.url)] ?? null;
  const blank = stack.blank;
  return blank ? { width: blank.cols * blank.cellPx, height: blank.rows * blank.cellPx } : null;
}

function preloadOneImage(url: string): Promise<Size | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const done = () => resolve(img.naturalWidth ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onload = done;
    img.onerror = () => resolve(null);
    img.src = url;
    if (img.complete) done();
  });
}
