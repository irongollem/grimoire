/**
 * Where a full-bleed map sits in its frame (#1460, frame 05 "Aim").
 *
 * The frame is the whole table; the cards float over it. The *free rect* is
 * what they leave uncovered, and every fit, pick and travel centres there. A
 * pose is the map's CSS scale plus the position of its top-left corner in the
 * frame's own pixels. Points on the map are image fractions (0..1), the same
 * units a pin is stored in.
 */

export interface Size { width: number; height: number }
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }
/** How far the cards and bars reach in from each edge of the frame, in pixels. */
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Pose { scale: number; x: number; y: number }
/** Cover fills the frame (geography); contain shows all of it (site plans, blank grids). */
export type MapRest = "cover" | "contain";

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Pixels of the map that always stay inside the free rect, on each axis. */
const KEEP_VISIBLE = 64;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const centreOf = (rect: Rect): Point => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

/** Never smaller than a pixel, so insets wider than the frame cannot turn a scale to zero. */
export function freeRect(frame: Size, insets: Insets): Rect {
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, frame.width - insets.left - insets.right),
    height: Math.max(1, frame.height - insets.top - insets.bottom),
  };
}

export function restScale(natural: Size, frame: Size, free: Rect, rest: MapRest): number {
  return rest === "cover"
    ? Math.max(frame.width / natural.width, frame.height / natural.height)
    : Math.min(free.width / natural.width, free.height / natural.height);
}

export function scaleBounds(natural: Size, frame: Size, free: Rect, rest: MapRest): { min: number; max: number } {
  return {
    min: restScale(natural, frame, free, "contain") / 2,
    max: Math.max(4 * restScale(natural, frame, free, rest), 2),
  };
}

/** Puts `point` of the map at the middle of the free rect, past the map's own edge if need be. */
export function centreOn(point: Point, natural: Size, scale: number, free: Rect): Pose {
  const centre = centreOf(free);
  return {
    scale,
    x: centre.x - point.x * natural.width * scale,
    y: centre.y - point.y * natural.height * scale,
  };
}

export function restPose(natural: Size, frame: Size, free: Rect, rest: MapRest, focus?: Point | null): Pose {
  return centreOn(focus ?? { x: 0.5, y: 0.5 }, natural, restScale(natural, frame, free, rest), free);
}

/**
 * Keeps part of the map inside the free rect. The kept strip is never more than
 * half the free rect, so any point of the map can still be brought to its centre.
 */
export function clampPose(pose: Pose, natural: Size, free: Rect, keep = KEEP_VISIBLE): Pose {
  const axis = (at: number, size: number, start: number, room: number) => {
    const strip = Math.min(keep, size, room / 2);
    return clamp(at, start + strip - size, start + room - strip);
  };
  return {
    scale: pose.scale,
    x: axis(pose.x, natural.width * pose.scale, free.x, free.width),
    y: axis(pose.y, natural.height * pose.scale, free.y, free.height),
  };
}

/** Scales by `factor` with the map point under `anchor` staying under it. */
export function zoomAbout(pose: Pose, factor: number, anchor: Point, bounds: { min: number; max: number }): Pose {
  const scale = clamp(pose.scale * factor, bounds.min, bounds.max);
  const ratio = scale / pose.scale;
  return { scale, x: anchor.x - (anchor.x - pose.x) * ratio, y: anchor.y - (anchor.y - pose.y) * ratio };
}

/** A card folded or opened: what was at the middle of the free rect stays there. */
export function shiftWithFree(pose: Pose, before: Rect, after: Rect): Pose {
  const from = centreOf(before);
  const to = centreOf(after);
  return { scale: pose.scale, x: pose.x + to.x - from.x, y: pose.y + to.y - from.y };
}

/** The box the map covers, in frame pixels. */
export function boxOf(pose: Pose, natural: Size): Rect {
  return { x: pose.x, y: pose.y, width: natural.width * pose.scale, height: natural.height * pose.scale };
}
