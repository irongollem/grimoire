/*
 * The two pens (#1456). The ruled pen leaves stroking to the canvas; the quill fills its own outline, so a
 * stroke swells, wavers, runs dry and runs past its corner. All noise is keyed by the stroke's key, and calls
 * are batched into one Shape per style until `flush`.
 *
 * The pen draws the points it is given: `HandSpec.wobble` of the vertices and `cornerJitter` are the caller's.
 */
import { hash32, rand01, stage } from "@/mapwright/lib/hash";
import type { HandSpec, Pressure } from "@/mapwright/lib/ink/hands";
import { noise1 } from "@/mapwright/lib/ink/inkNoise";
import type { LayerId, OpSink, Pen, PenStroke, Rgb, Shape, Sheet } from "@/mapwright/lib/ink/types";

const SLOW = stage("ink.pen.slow");
const FAST = stage("ink.pen.fast");
const PRESS = stage("ink.pen.press");
const DRY = stage("ink.pen.dry");
const BLOT = stage("ink.pen.blot");
const OVER = stage("ink.pen.over");
const PIECE = stage("ink.pen.piece");
const LOAD = stage("ink.pen.load");

/** Units between the samples of a quill stroke. */
const STEP = 3.2;
/** The wander is this many units, peak to peak, at `WANDER_WOBBLE`: a slow drift and a fast tremor. */
const SLOW_SWAY = 2.3;
const FAST_SWAY = 0.7;
const WANDER_WOBBLE = 1.05;
const TAPER = 0.75;
/** How near to dry, in noise, the stroke starts to starve. */
const STARVE = 0.08;
/** A blot's radius against the stroke's width, least and most, and the shortest stroke that may start with one. */
const BLOT_RADIUS = [0.65, 1.35] as const;
const BLOT_FROM = 24;
/** How much lighter and how much heavier than its weight an edge may be ruled, by what is left on the quill. */
const LOAD_RANGE = [0.65, 1.35] as const;
const DOT_RADIUS = 0.7;
const DOT_SPACING = 3.2;
/** Numbers in one filled path before another is begun: a canvas fills many small paths far faster than one huge one. */
const PATH_FULL = 6000;
const D = Math.SQRT1_2;
/** Wound the same way as a ribbon, so that under the nonzero rule a blot never punches a hole in it. */
const OCTAGON = [1, 0, D, -D, 0, -1, -D, -D, -1, 0, -D, D, 0, 1, D, D];

/** The most the middle of a stroke strays from the path it was given, in units. Its half width is on top. */
export function maxWander(hand: HandSpec): number {
  if (hand.pen === "ruled") return 0;
  return (hand.wobble / WANDER_WOBBLE) * ((SLOW_SWAY + FAST_SWAY) / 2) + hand.overshoot[1];
}

export const nullPen: Pen = {
  line: () => {},
  edges: () => {},
  tick: () => {},
  flush: () => {},
};

interface FillBatch {
  t: "fill";
  rgb: Rgb;
  alpha: number;
  points: number[];
  starts: number[];
}

interface StrokeBatch {
  t: "stroke";
  rgb: Rgb;
  alpha: number;
  width: number;
  dash: readonly number[] | undefined;
  closed: boolean;
  points: number[];
  starts: number[];
}

interface DotBatch {
  t: "discs";
  rgb: Rgb;
  alpha: number;
  xyr: number[];
}

type Batch = FillBatch | StrokeBatch | DotBatch;

interface Ribbon {
  width: number;
  key: number;
  pressure: Pressure | null;
  dryBreak: number | null;
  wander: number;
  taper: boolean;
  load?: number;
}

export function createPen(hand: HandSpec, sheet: Sheet): Pen {
  const { seed } = sheet;
  const batches = new Map<string, Batch>();
  // Scratch, reused by every stroke: the resampled centre line and the right-hand side of the ribbon.
  const xs: number[] = [];
  const ys: number[] = [];
  const at: number[] = [];
  const right: number[] = [];

  const widthOf = (stroke: PenStroke) => sheet.weight(stroke.weight) * hand.weightScale[stroke.weight];
  const rgbOf = (stroke: PenStroke) => stroke.rgb ?? hand.ink;
  const alphaOf = (stroke: PenStroke) => (stroke.alpha ?? 1) * hand.inkAlpha;

  function fillBatch(rgb: Rgb, alpha: number): FillBatch {
    const id = `f${rgb[0]},${rgb[1]},${rgb[2]},${alpha}`;
    const found = batches.get(id);
    if (found?.t === "fill") {
      if (found.points.length < PATH_FULL) return found;
      // Set it aside under a name of its own; it is still drawn at the flush.
      batches.delete(id);
      batches.set(`${id}#${batches.size}`, found);
    }
    const made: FillBatch = { t: "fill", rgb, alpha, points: [], starts: [] };
    batches.set(id, made);
    return made;
  }

  function strokeBatch(stroke: PenStroke, closed: boolean): StrokeBatch {
    const rgb = rgbOf(stroke);
    const alpha = alphaOf(stroke);
    const width = widthOf(stroke);
    const dash = typeof stroke.dash === "string" ? undefined : stroke.dash;
    const id = `s${rgb[0]},${rgb[1]},${rgb[2]},${alpha},${width},${closed},${dash?.join(" ")}`;
    const found = batches.get(id);
    if (found?.t === "stroke") return found;
    const made: StrokeBatch = { t: "stroke", rgb, alpha, width, dash, closed, points: [], starts: [] };
    batches.set(id, made);
    return made;
  }

  function dotBatch(rgb: Rgb, alpha: number): DotBatch {
    const id = `d${rgb[0]},${rgb[1]},${rgb[2]},${alpha}`;
    const found = batches.get(id);
    if (found?.t === "discs") return found;
    const made: DotBatch = { t: "discs", rgb, alpha, xyr: [] };
    batches.set(id, made);
    return made;
  }

  /** Puts `path`, sampled every `STEP` units or closer, into the scratch and returns its length. */
  function resample(path: ArrayLike<number>): number {
    xs.length = ys.length = at.length = 0;
    xs.push(path[0]);
    ys.push(path[1]);
    at.push(0);
    let length = 0;
    for (let i = 2; i + 1 < path.length; i += 2) {
      const ax = path[i - 2];
      const ay = path[i - 1];
      const dx = path[i] - ax;
      const dy = path[i + 1] - ay;
      const span = Math.sqrt(dx * dx + dy * dy);
      if (span === 0) continue;
      const parts = Math.ceil(span / STEP);
      for (let p = 1; p <= parts; p++) {
        xs.push(ax + (dx * p) / parts);
        ys.push(ay + (dy * p) / parts);
        at.push(length + (span * p) / parts);
      }
      length += span;
    }
    return length;
  }

  /** A filled outline along `path`: left side forward, right side back, cut wherever the pen ran dry. */
  function ribbon(batch: FillBatch, path: ArrayLike<number>, spec: Ribbon): number {
    const length = resample(path);
    const n = xs.length;
    if (n < 2) return 0;
    const { key, pressure, dryBreak, wander, width, taper, load = 1 } = spec;
    const { points, starts } = batch;
    // A short stroke has no room to drift as far as a long one.
    const sway = wander * Math.min(1, 0.35 + length / 24);
    let from = points.length;
    right.length = 0;
    const close = () => {
      if (right.length >= 4) {
        starts.push(from / 2);
        for (let i = right.length - 2; i >= 0; i -= 2) points.push(right[i], right[i + 1]);
      } else {
        points.length = from;
      }
      right.length = 0;
      from = points.length;
    };

    for (let i = 0; i < n; i++) {
      const s = at[i];
      let wet = 1;
      // A freshly dipped quill does not skip, which also keeps a short edge from vanishing.
      if (dryBreak !== null && pressure && s > 2 * pressure.attackLength) {
        const left = dryBreak - noise01(DRY, key, s / 30);
        if (left < 0) {
          close();
          continue;
        }
        wet = Math.min(1, 0.3 + (0.7 * left) / STARVE);
      }
      const before = i === 0 ? 0 : i - 1;
      const after = i === n - 1 ? i : i + 1;
      const tx = xs[after] - xs[before];
      const ty = ys[after] - ys[before];
      const tl = Math.sqrt(tx * tx + ty * ty);
      const nx = tl === 0 ? 0 : -ty / tl;
      const ny = tl === 0 ? 1 : tx / tl;
      const f = s / length;
      let press = 1;
      if (pressure) {
        press = pressure.base + pressure.swing * noise01(PRESS, key, s / 34);
        press += pressure.attack * Math.max(0, 1 - s / pressure.attackLength);
        if (f > pressure.tailFrom) press *= 1 - ((f - pressure.tailFrom) / (1 - pressure.tailFrom)) * pressure.tail;
      }
      if (taper) press *= 1 - TAPER * f;
      press *= wet * load;
      const drift =
        sway === 0
          ? 0
          : sway * ((noise01(SLOW, key, s / 26) - 0.5) * SLOW_SWAY + (noise01(FAST, key, s / 7) - 0.5) * FAST_SWAY);
      const x = xs[i] + nx * drift;
      const y = ys[i] + ny * drift;
      const half = (width * press) / 2;
      points.push(x + nx * half, y + ny * half);
      right.push(x - nx * half, y - ny * half);
    }
    close();
    return length;
  }

  function noise01(st: typeof SLOW, key: number, s: number): number {
    return (noise1(seed, st, key, s) + 1) / 2;
  }

  function quillRibbon(batch: FillBatch, path: ArrayLike<number>, stroke: PenStroke, key: number, load = 1): void {
    const width = widthOf(stroke);
    const length = ribbon(batch, path, {
      load,
      width,
      key,
      pressure: hand.pressure,
      dryBreak: stroke.breaks ? hand.dryBreak : null,
      wander: hand.wobble / WANDER_WOBBLE,
      taper: stroke.taper === true,
    });
    // A blot on a short edge sits at a corner and reads as a square stuck there.
    if (length >= BLOT_FROM && rand01(seed, BLOT, key, 0) < hand.blot) {
      const r = width * (BLOT_RADIUS[0] + (BLOT_RADIUS[1] - BLOT_RADIUS[0]) * rand01(seed, BLOT, key, 1));
      batch.starts.push(batch.points.length / 2);
      for (let i = 0; i < OCTAGON.length; i += 2) {
        batch.points.push(path[0] + OCTAGON[i] * r, path[1] + OCTAGON[i + 1] * r);
      }
    }
  }

  function dots(path: ArrayLike<number>, stroke: PenStroke): void {
    const spacing = hand.trail.style === "dots" ? hand.trail.spacing : DOT_SPACING;
    const batch = dotBatch(rgbOf(stroke), alphaOf(stroke));
    const radius = widthOf(stroke) * DOT_RADIUS;
    let next = 0;
    let walked = 0;
    for (let i = 2; i + 1 < path.length; i += 2) {
      const dx = path[i] - path[i - 2];
      const dy = path[i + 1] - path[i - 1];
      const span = Math.sqrt(dx * dx + dy * dy);
      for (; span > 0 && next <= walked + span; next += spacing) {
        const f = (next - walked) / span;
        batch.xyr.push(path[i - 2] + dx * f, path[i - 1] + dy * f, radius);
      }
      walked += span;
    }
  }

  /** The quill's own dashes: each is a stroke of its own, so it is loaded and lifted like one. */
  function dashed(path: ArrayLike<number>, pattern: readonly number[], stroke: PenStroke): void {
    if (!pattern.some((part) => part > 0)) return;
    const batch = fillBatch(rgbOf(stroke), alphaOf(stroke));
    let index = 0;
    let left = pattern[0];
    let piece = [path[0], path[1]];
    let pieces = 0;
    const lift = () => {
      if (index % 2 === 0) quillRibbon(batch, piece, stroke, hash32(seed, PIECE, stroke.key, pieces++));
    };
    for (let i = 2; i + 1 < path.length; i += 2) {
      let ax = path[i - 2];
      let ay = path[i - 1];
      const bx = path[i];
      const by = path[i + 1];
      let span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      while (span > left) {
        const f = left / span;
        ax += (bx - ax) * f;
        ay += (by - ay) * f;
        span -= left;
        piece.push(ax, ay);
        lift();
        piece = [ax, ay];
        index++;
        left = pattern[index % pattern.length];
      }
      left -= span;
      piece.push(bx, by);
    }
    lift();
  }

  function solid(path: ArrayLike<number>, closed: boolean, stroke: PenStroke): void {
    if (stroke.taper) {
      const spec = { width: widthOf(stroke), key: stroke.key, pressure: null, dryBreak: null, wander: 0, taper: true };
      ribbon(fillBatch(rgbOf(stroke), alphaOf(stroke)), path, spec);
      return;
    }
    const batch = strokeBatch(stroke, closed);
    batch.starts.push(batch.points.length / 2);
    for (let i = 0; i < path.length; i++) batch.points.push(path[i]);
  }

  /** The path with its first point again, for the pens that cannot close a subpath themselves. */
  function shut(pts: ArrayLike<number>): number[] {
    const path = Array.from(pts);
    path.push(pts[0], pts[1]);
    return path;
  }

  function line(pts: ArrayLike<number>, closed: boolean, stroke: PenStroke): void {
    if (pts.length < 4) return;
    if (stroke.dash === "dots") return dots(closed ? shut(pts) : pts, stroke);
    if (hand.pen === "ruled") return solid(stroke.taper && closed ? shut(pts) : pts, closed, stroke);
    const path = closed ? shut(pts) : Array.from(pts);
    if (stroke.dash) return dashed(path, stroke.dash, stroke);
    if (closed) {
      // The hand comes round and runs a little way over where it began.
      const dx = pts[2] - pts[0];
      const dy = pts[3] - pts[1];
      const span = Math.sqrt(dx * dx + dy * dy);
      const f = span === 0 ? 0 : Math.min(1, hand.overshoot[1] / span);
      path.push(pts[0] + dx * f, pts[1] + dy * f);
    }
    quillRibbon(fillBatch(rgbOf(stroke), alphaOf(stroke)), path, stroke, stroke.key);
  }

  /** One quill edge, run past both its corners. */
  function ruledByHand(x0: number, y0: number, x1: number, y1: number, stroke: PenStroke, key: number): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const span = Math.sqrt(dx * dx + dy * dy);
    if (span === 0) return;
    const [least, most] = hand.overshoot;
    const past = (end: number) => Math.min(span / 4, least + (most - least) * rand01(seed, OVER, key, end)) / span;
    const a = past(0);
    const b = past(1);
    const path = [x0 - dx * a, y0 - dy * a, x1 + dx * b, y1 + dy * b];
    if (stroke.dash === "dots") return dots(path, stroke);
    if (stroke.dash) return dashed(path, stroke.dash, { ...stroke, key });
    const load = LOAD_RANGE[0] + (LOAD_RANGE[1] - LOAD_RANGE[0]) * rand01(seed, LOAD, key, 0);
    quillRibbon(fillBatch(rgbOf(stroke), alphaOf(stroke)), path, stroke, key, load);
  }

  function edges(pts: ArrayLike<number>, closed: boolean, stroke: PenStroke, skip?: readonly boolean[]): void {
    const n = pts.length / 2;
    if (n < 2) return;
    const count = closed ? n : n - 1;
    if (hand.pen === "quill") {
      for (let i = 0; i < count; i++) {
        if (skip?.[i]) continue;
        const j = (i + 1) % n;
        ruledByHand(pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1], stroke, hash32(seed, PIECE, stroke.key, i));
      }
      return;
    }
    // Edges that meet are drawn as one path, so the canvas mitres the corner.
    let gap = -1;
    for (let i = 0; skip && i < count && gap < 0; i++) if (skip[i]) gap = i;
    if (gap < 0) return line(pts, closed, stroke);
    let run: number[] = [];
    const emit = () => {
      if (run.length >= 4) line(run, false, stroke);
      run = [];
    };
    // Round a ring from just past a gap, so a run across the seam stays whole.
    const first = closed ? gap + 1 : 0;
    for (let step = 0; step < count; step++) {
      const i = (first + step) % count;
      if (skip?.[i]) {
        emit();
        continue;
      }
      const j = (i + 1) % n;
      if (run.length === 0) run.push(pts[2 * i], pts[2 * i + 1]);
      run.push(pts[2 * j], pts[2 * j + 1]);
    }
    emit();
  }

  function shapeFrom(points: number[], starts: number[], closed: boolean): Shape {
    return { points: Float32Array.from(points), starts: Uint32Array.from(starts), closed };
  }

  function flush(sink: OpSink, layer: LayerId): void {
    for (const batch of batches.values()) {
      const { rgb, alpha } = batch;
      if (batch.t === "discs") {
        if (batch.xyr.length) sink.push(layer, { t: "discs", xyr: Float32Array.from(batch.xyr), rgb, alpha });
      } else if (batch.starts.length === 0) {
        continue;
      } else if (batch.t === "fill") {
        sink.push(layer, { t: "fill", shape: shapeFrom(batch.points, batch.starts, true), rgb, alpha });
      } else {
        const { width, dash } = batch;
        const shape = shapeFrom(batch.points, batch.starts, batch.closed);
        const cap = dash ? "butt" : "round";
        sink.push(layer, { t: "stroke", shape, rgb, alpha, width, cap, join: "miter", ...(dash && { dash }) });
      }
    }
    batches.clear();
  }

  return {
    line,
    edges,
    tick: (x0, y0, x1, y1, stroke) => line([x0, y0, x1, y1], false, stroke),
    flush,
  };
}
