/**
 * Moments: something that happens to a part once (a chest opens, a pear drops), then the nook carries on. Pure:
 * the same inputs give the same frame, so a Reel can film a timed moment at exact seconds and a page can start
 * one on a tap. `elapsed` everywhere is seconds since the moment began, or null when it is not playing.
 */
import { pathSampler } from "./pathMotion.ts";
import type { Layer, Moment, Point, Rect, Reveal, Scene, View } from "./scene.ts";
import { layerScreenRect, projectorFor } from "./stageGeometry.ts";

export type MomentPhase = "rest" | "lead" | "changing" | "held" | "returning";

export interface MomentState {
  phase: MomentPhase;
  /** 0 at rest, rising 0 to 1 through "changing", 1 while held, falling 1 to 0 through "returning". */
  progress: number;
  /** A shudder before the change, in room pixels and radians; zero outside the lead-in. */
  shake: { dx: number; dy: number; rotate: number };
}

/** Taps recorded in absolute seconds, by layer id, and the time now in the same clock. */
export interface MomentClock {
  now: number;
  fired: ReadonlyMap<string, number>;
}

/** The whole moment from the first shudder to the part being back at rest. */
export function momentLength(m: Moment): number {
  return (m.leadIn ?? 0) + m.duration + m.hold + m.duration;
}

/**
 * Whether the moment can be kept: a timed one must start inside the loop and finish before it ends, or the loop
 * would jump where the part goes back. A tap-only moment can start at any time, so it always fits.
 */
export function momentFits(m: Moment, loop: number): boolean {
  if (m.at === undefined) return true;
  return m.at >= 0 && m.at + momentLength(m) <= loop;
}

const smooth = (x: number) => x * x * (3 - 2 * x);
const MAX_SHAKE = (1.5 * Math.PI) / 180;

/** Where a moment is `elapsed` seconds after it began; `size` (room pixels, the part's width) scales the shudder. */
export function momentAt(m: Moment, elapsed: number | null, size = 0): MomentState {
  const rest: MomentState = { phase: "rest", progress: 0, shake: { dx: 0, dy: 0, rotate: 0 } };
  if (elapsed === null || elapsed < 0) return rest;
  const lead = m.leadIn ?? 0;
  if (elapsed < lead) {
    const p = elapsed / lead;
    const decay = 1 - p;
    // Three quick swings and a small sideways tremble, dying away: a shudder, not a wobble that keeps going.
    return {
      phase: "lead",
      progress: 0,
      shake: { dx: Math.sin(p * Math.PI * 14) * decay * size * 0.006, dy: 0, rotate: Math.sin(p * Math.PI * 6) * decay * MAX_SHAKE },
    };
  }
  let e = elapsed - lead;
  if (e < m.duration) return { ...rest, phase: "changing", progress: smooth(e / m.duration) };
  e -= m.duration;
  if (e < m.hold) return { ...rest, phase: "held", progress: 1 };
  e -= m.hold;
  if (e < m.duration) return { ...rest, phase: "returning", progress: 1 - smooth(e / m.duration) };
  return rest;
}

/**
 * Which start applies to a layer at loop time `t`: a tap still playing wins, then a timed moment inside its
 * window, else none. Without a clock only timed moments play (a Reel passes none).
 */
export function elapsedFor(layer: Layer, t: number, clock?: MomentClock): number | null {
  const m = layer.moment;
  if (!m) return null;
  const length = momentLength(m);
  const fired = clock?.fired.get(layer.id);
  if (clock && m.onTap && fired !== undefined) {
    const since = clock.now - fired;
    if (since >= 0 && since < length) return since;
  }
  if (m.at !== undefined && t >= m.at && t < m.at + length) return t - m.at;
  return null;
}

/** True when an appearing part has not come in yet: it is not drawn at all, nor is its shadow. */
export function isHidden(m: Moment, state: MomentState): boolean {
  return m.change.kind === "appear" && state.progress <= 0;
}

/** The part's own opacity through the moment: a fade-in follows progress; a part that has travelled fades as it goes back. */
export function momentAlpha(m: Moment, state: MomentState): number {
  const c = m.change;
  if (c.kind === "appear") return c.reveal.kind === "fade" ? state.progress : 1;
  if (c.kind === "travel") return state.phase === "returning" ? state.progress : 1;
  return 1;
}

/**
 * Where a travelling part is: along its path outward only (`pathSampler` makes the first half of a cycle the
 * outward trip), staying at the end while held and while it fades back. Never quite the half: there the sampler is
 * already on its way home, so a part that turns as it goes faced backwards the moment it arrived.
 */
const ARRIVED = 1 - 1e-6;
const samplers = new WeakMap<Point[], ReturnType<typeof pathSampler>>();
export function travelAt(change: Extract<Moment["change"], { kind: "travel" }>, state: MomentState): { dx: number; dy: number; rotate: number; scale: number } {
  // A path under two points (one saved mid-drawing) has nowhere to go: the part stays where it is.
  if (change.points.length < 2) return { dx: 0, dy: 0, rotate: 0, scale: 1 };
  let sampler = samplers.get(change.points);
  if (!sampler) {
    sampler = pathSampler(change.points, false);
    samplers.set(change.points, sampler);
  }
  const u = Math.min(ARRIVED, state.phase === "returning" ? 1 : state.progress) * 0.5;
  const at = sampler(u);
  // Grows with how far along it is, and keeps its arrival size while it fades back.
  const scale = 1 + ((change.grow ?? 1) - 1) * Math.min(1, u * 2);
  return { dx: at.x, dy: at.y, rotate: change.turn ? at.angle : 0, scale };
}

/**
 * Where a wipe has reached, as fractions of the part's drawn rectangle: `revealed` is the part the new picture
 * covers, `rest` what is still the old one. The edge starts at `from` and moves across by `progress`.
 */
export function wipeRegions(from: Extract<Reveal, { kind: "wipe" }>["from"], progress: number): { revealed: Rect; rest: Rect } {
  const p = Math.min(1, Math.max(0, progress));
  switch (from) {
    case "left":
      return { revealed: { x: 0, y: 0, w: p, h: 1 }, rest: { x: p, y: 0, w: 1 - p, h: 1 } };
    case "right":
      return { revealed: { x: 1 - p, y: 0, w: p, h: 1 }, rest: { x: 0, y: 0, w: 1 - p, h: 1 } };
    case "top":
      return { revealed: { x: 0, y: 0, w: 1, h: p }, rest: { x: 0, y: p, w: 1, h: 1 - p } };
    case "bottom":
      return { revealed: { x: 0, y: 1 - p, w: 1, h: p }, rest: { x: 0, y: 0, w: 1, h: 1 - p } };
  }
}

/**
 * The layer a tap at `point` (stage CSS pixels) lands on: the topmost whose moment plays on a tap and whose drawn
 * rectangle holds the point. `sizes` is each layer's image size by id (a layer not loaded cannot be hit).
 * `opaqueAt` (u, v of the image, 0..1) lets the caller refuse a transparent pixel so a tap passes through to what
 * is behind; without it the rectangle decides and the part's own movement is ignored, as in stageGeometry.
 */
export function tapTarget(
  scene: Scene,
  sizes: ReadonlyMap<string, { width: number; height: number }>,
  t: number,
  point: Point,
  stage: { width: number; height: number },
  view: View,
  opaqueAt?: (layerId: string, u: number, v: number) => boolean,
): string | null {
  const projector = projectorFor(scene, stage, view, t);
  for (let i = scene.stack.length - 1; i >= 0; i--) {
    const item = scene.stack[i];
    if (item.kind !== "layer" || !item.moment?.onTap) continue;
    const size = sizes.get(item.id);
    if (!size || size.width <= 0) continue;
    const r = layerScreenRect(projector, item, size.height / size.width);
    if (point.x < r.x || point.x > r.x + r.w || point.y < r.y || point.y > r.y + r.h) continue;
    if (opaqueAt && !opaqueAt(item.id, (point.x - r.x) / r.w, (point.y - r.y) / r.h)) continue;
    return item.id;
  }
  return null;
}
