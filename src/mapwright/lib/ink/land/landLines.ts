/*
 * The land's linework (#1456, story 10): the coast and its two soundings, the rivers as strokes that swell with what
 * they carry, and the realm borders, as the canvas's `drawLand` laid them. Everything is keyed by metres, so a
 * pan or a zoom leaves the hand where it was; a line is cut to the runs the sheet shows, so a window of a thousand
 * kilometres of coast costs what it shows.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { looksBack } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { OpSink, Sheet } from "@/mapwright/lib/ink/types";
import { RIVER_FLOW } from "@/mapwright/lib/land/rivers";
import { smoothstep } from "@/mapwright/lib/town/params";
import type { LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

const WIDTH = stage("ink.land.river.width");

/** Metres beyond the sheet that a line is still kept, so a thick stroke does not end at the frame. */
const MARGIN = 6_000;

/**
 * Brooks come in as the view narrows, and grow to their full width: nothing at a view this wide, all of it at this
 * narrow, one smooth rule between, so no brook pops in at a zoom.
 */
export const BROOK_NONE_AT = 300_000;
export const BROOK_FULL_AT = 150_000;
/** Rivers swell by this much when the view is `RIVER_NEAR` wide or narrower, and not at all from `RIVER_FAR`. */
const RIVER_FAR = 400_000;
const RIVER_NEAR = 40_000;
const RIVER_SWELL = 0.6;
/** Units: the least and the most a river is wide, before the view's swell. */
const WIDTH_LEAST = 0.6;
const WIDTH_MOST = 3.6;
/** The soundings' ink, by line (nearest to the shore first): alpha. */
const SOUNDING_ALPHA = [0.45, 0.3] as const;
const SOUNDING_DASH = [
  [19, 8],
  [8, 11],
] as const;
/** Units: the realm border's soft band. */
const BAND_WIDTH = 13;
const BAND_ALPHA = 0.13;
const BAND_RGB = [168, 58, 40] as const;

/** The runs of `line` that the sheet shows, each with one point either side so a stroke runs off the edge. */
export function visibleRuns(line: readonly Point[], sheet: Sheet, margin = MARGIN): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  let before: Point | null = null;
  for (let i = 0; i < line.length; i++) {
    const point = line[i];
    if (sheet.visible(point[0], point[1], margin)) {
      if (run.length === 0 && before) run.push(before);
      run.push(point);
    } else {
      if (run.length > 0) {
        run.push(point);
        runs.push(run);
        run = [];
      }
      before = point;
    }
  }
  if (run.length > 0) runs.push(run);
  return runs.filter((r) => r.length >= 2);
}

/** The width of a river or brook at a point, in units, before its hand: the canvas's rule on its own scale. */
export function riverWidth(flow: number, brook: boolean, viewWidth: number): number {
  const swell = 1 + RIVER_SWELL * (1 - smoothstep(RIVER_NEAR, RIVER_FAR, viewWidth));
  const width = Math.min(WIDTH_MOST, Math.max(WIDTH_LEAST, 0.5 + Math.sqrt(flow / RIVER_FLOW) * 0.62)) * swell;
  // A brook is as wide as a river of its flow would be, and shown only as far as the view has narrowed.
  return brook ? width * (1 - smoothstep(BROOK_FULL_AT, BROOK_NONE_AT, viewWidth)) : width;
}

/** The coast and the soundings, on the "ink" layer. */
export function coastOps(draw: LandDraw, sink: OpSink): void {
  const { pen, sheet, hand, mood } = draw;
  draw.shoals.forEach((lines, level) => {
    for (const line of lines) {
      for (const run of visibleRuns(line, sheet)) {
        pen.line(sheet.ring(run, hand.wobble), false, {
          id: `sounding:${level}`,
          weight: 0,
          rgb: mood.waterInk,
          alpha: SOUNDING_ALPHA[level] ?? 0.3,
          dash: hand.pen === "ruled" ? SOUNDING_DASH[level] : undefined,
          breaks: hand.pen !== "ruled",
          key: keyAt(run[0][0], run[0][1], 31 + level),
        });
      }
    }
  });
  pen.flush(sink, "ink");
  for (const line of draw.coast) {
    for (const run of visibleRuns(line, sheet)) {
      pen.line(sheet.ring(run, hand.wobble), false, { id: "coast", weight: 2, key: keyAt(run[0][0], run[0][1], 30) });
    }
  }
  pen.flush(sink, "ink");
}

/** One river's outline: a ribbon whose width follows what the river carries, thin at the spring and heavy at the mouth. */
function ribbon(river: LandRiver, run: readonly Point[], first: number, draw: LandDraw): number[] {
  const { sheet, hand, view } = draw;
  const ring = sheet.ring(run, hand.wobble);
  const n = run.length;
  const left: number[] = [];
  const right: number[] = [];
  let width = 0.5;
  for (let a = 0; a < n; a++) {
    const flow = river.flow[Math.min(river.flow.length - 1, first + a)];
    const w = riverWidth(flow, river.brook, view.width);
    // The hand's pen varies the width as it goes; the surveyor's is even.
    const hands = hand.pen === "ruled" ? 1 : 0.85 + 0.3 * rand01(sheet.seed, WIDTH, Math.round(run[a][0] / 512), Math.round(run[a][1] / 512));
    width += ((w * hands) - width) * 0.12;
    const from = Math.max(a - 3, 0);
    const to = Math.min(a + 3, n - 1);
    const dx = ring[2 * to] - ring[2 * from];
    const dy = ring[2 * to + 1] - ring[2 * from + 1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    left.push(ring[2 * a] + (nx * width) / 2, ring[2 * a + 1] + (ny * width) / 2);
    right.push(ring[2 * a] - (nx * width) / 2, ring[2 * a + 1] - (ny * width) / 2);
  }
  const out = left.slice();
  for (let i = right.length - 2; i >= 0; i -= 2) out.push(right[i], right[i + 1]);
  return out;
}

/** The rivers and, when the view is narrow enough, the brooks: one fill of the water's ink on the "ink" layer. */
export function riverOps(draw: LandDraw, sink: OpSink): void {
  const { sheet, hand, mood, view } = draw;
  const paths: number[][] = [];
  for (const river of draw.model.rivers) {
    if (river.brook && riverWidth(RIVER_FLOW, true, view.width) <= 0) continue;
    // Index of each run's first point in the river, so the flow lines up after the run was cut.
    for (const run of visibleRuns(river.points, sheet)) {
      const first = river.points.indexOf(run[0]);
      paths.push(ribbon(river, run, first < 0 ? 0 : first, draw));
    }
  }
  if (paths.length === 0) return;
  sink.push("ink", { t: "fill", shape: shapeOf(paths, true), rgb: mood.waterInk, alpha: hand.inkAlpha });
}

/**
 * The realm borders that stand at the year: a soft band under a dotted line. A frontier with land nobody holds is the
 * line alone, fainter: there is no neighbour to colour.
 */
export function borderOps(draw: LandDraw, sink: OpSink): void {
  const { pen, sheet, hand, mood, paint, growth } = draw;
  const past = looksBack(draw);
  for (const border of draw.model.borders) {
    if (border.born > growth || (border.until !== undefined && border.until <= growth)) continue;
    const frontier = border.between[1] === -1;
    for (const run of visibleRuns(border.points, sheet)) {
      const ring = sheet.ring(run, hand.wobble);
      if (paint.ground && !frontier) {
        sink.push("wash", { t: "stroke", shape: shapeOf([ring], false), rgb: BAND_RGB, alpha: past ? 2 * BAND_ALPHA : BAND_ALPHA, width: past ? BAND_WIDTH + 3 : BAND_WIDTH, cap: "round", join: "round" });
      }
      pen.line(ring, false, {
        id: `border:${border.id}`,
        weight: past && !frontier ? 2 : 1,
        rgb: mood.tones.rubric,
        alpha: (frontier ? 0.5 : 0.8) + (past ? 0.2 : 0),
        dash: hand.pen === "ruled" ? [6, 5] : "dots",
        key: keyAt(run[0][0], run[0][1], 32),
      });
    }
  }
  pen.flush(sink, "ink");
}
