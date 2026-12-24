/*
 * Names lettered along a line (#1465, `layers.labels`), in the face of the one-square labels. Plain arithmetic with
 * no DOM: the caller measures, so the editor, the bake and the battle map cut from a town share one layout.
 *
 * A label is the DM's alone unless `players` is exactly `true`. Everything that makes a picture players see asks
 * `isShownToPlayers`, both for what it letters and for how big the picture is.
 */
import { canvasMeasure, labelFont, type MeasureLabel } from "./annotationFit";
import type { LineLabel } from "@/types/dungeonMap.types";

type Point = [number, number];

/** One letter: where its middle sits, and how far it is turned (radians, clockwise on a canvas). */
export interface LineGlyph {
  char: string;
  x: number;
  y: number;
  angle: number;
}

export interface LineLayout {
  /** The letter height the line was set at: the one asked for, or smaller where the line is short. */
  size: number;
  glyphs: LineGlyph[];
}

/** The share of its size a label may shrink to before its line counts as too short. */
const SMALLEST_SHARE = 0.7;
const HIDDEN_ALPHA = 0.55;

/** The picture a label must not be cut off by, in the path's unit. */
export interface LineFrame {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const isShownToPlayers = (label: LineLabel): boolean => label.players === true;

/** Chaikin's corner cutting on an open line: both ends stay where they are. */
function cutCorners(path: readonly Point[]): Point[] {
  if (path.length < 3) return [...path];
  const out: Point[] = [path[0]];
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = path[i];
    const [bx, by] = path[i + 1];
    if (i > 0) out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
    if (i + 2 < path.length) out.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(path[path.length - 1]);
  return out;
}

interface Line {
  length: number;
  /** The point `s` along the line and the direction there; past either end the line runs on straight. */
  at: (s: number) => { x: number; y: number; dx: number; dy: number };
}

function measuredLine(points: readonly Point[]): Line {
  const segments: { x: number; y: number; dx: number; dy: number; start: number }[] = [];
  let length = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [x, y] = points[i];
    const vx = points[i + 1][0] - x;
    const vy = points[i + 1][1] - y;
    const run = Math.sqrt(vx * vx + vy * vy);
    if (run === 0) continue;
    segments.push({ x, y, dx: vx / run, dy: vy / run, start: length });
    length += run;
  }
  // A line with no length (one point, or the same point twice) letters level through it.
  if (segments.length === 0) segments.push({ x: points[0][0], y: points[0][1], dx: 1, dy: 0, start: 0 });
  return {
    length,
    at: (s) => {
      let seg = segments[0];
      for (const next of segments) {
        if (next.start > s) break;
        seg = next;
      }
      const run = s - seg.start;
      return { x: seg.x + seg.dx * run, y: seg.y + seg.dy * run, dx: seg.dx, dy: seg.dy };
    },
  };
}

/** `shift` moves the run that far along the line from its middle. */
function letter(measure: MeasureLabel, chars: readonly string[], path: readonly Point[], size: number, shift = 0): LineLayout {
  const widths = chars.map((c) => measure(c, size));
  const total = widths.reduce((sum, w) => sum + w, 0);
  const smooth = cutCorners(cutCorners(path));
  let line = measuredLine(smooth);
  const from = line.at((line.length - total) / 2);
  const to = line.at((line.length + total) / 2);
  // A run that would read right to left is set from the other end, so no name stands upside down; straight up and
  // down reads upwards.
  const upright = Math.abs(to.x - from.x) < 1e-9;
  if (upright ? to.y > from.y : to.x < from.x) line = measuredLine([...smooth].reverse());
  let s = (line.length - total) / 2 + shift;
  const glyphs = chars.map((char, i) => {
    const { x, y, dx, dy } = line.at(s + widths[i] / 2);
    s += widths[i];
    return { char, x, y, angle: Math.atan2(dy, dx) };
  });
  return { size, glyphs };
}

/** Whether every letter, turned as it is set, lies inside the frame. */
function inFrame(measure: MeasureLabel, { size, glyphs }: LineLayout, { x0, y0, x1, y1 }: LineFrame): boolean {
  return glyphs.every(({ char, x, y, angle }) => {
    const [wide, tall] = [measure(char, size) / 2, size / 2];
    const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
    const [rx, ry] = [c * wide + s * tall, s * wide + c * tall];
    return x - rx >= x0 && x + rx <= x1 && y - ry >= y0 && y + ry <= y1;
  });
}

/**
 * The run at `size`, as near the middle of its line as the frame allows: it slides until the line's end (or, for a
 * name longer than its line, until its own end meets the line's). Null when no such place holds it all.
 */
function placed(measure: MeasureLabel, chars: readonly string[], path: readonly Point[], size: number, frame?: LineFrame): LineLayout | null {
  const middle = letter(measure, chars, path, size);
  if (!frame || inFrame(measure, middle, frame)) return middle;
  const total = chars.reduce((sum, c) => sum + measure(c, size), 0);
  const slack = Math.abs(measuredLine(cutCorners(cutCorners(path))).length - total) / 2;
  const step = size / 4;
  for (let off = step; off < slack + step; off += step) {
    for (const shift of [Math.min(off, slack), -Math.min(off, slack)]) {
      const moved = letter(measure, chars, path, size, shift);
      if (inFrame(measure, moved, frame)) return moved;
    }
  }
  return null;
}

/**
 * `text` centred along `path`, set at `sizePx` or shrunk to no less than 70% of it. Null when the line is still too
 * short, or there is nothing to letter. With a `frame`, it is also moved (or shrunk) to stay inside it, and null when
 * it cannot. `path`, `sizePx` and `frame` are in the same unit, whatever `measure` answers in.
 */
export function layoutLineLabel(measure: MeasureLabel, text: string, path: readonly Point[], sizePx: number, frame?: LineFrame): LineLayout | null {
  const chars = Array.from(text);
  if (chars.length === 0 || path.length < 2) return null;
  const width = chars.reduce((sum, c) => sum + measure(c, sizePx), 0);
  const room = measuredLine(cutCorners(cutCorners(path))).length;
  const size = width <= room ? sizePx : (sizePx * room) / width;
  if (size < sizePx * SMALLEST_SHARE) return null;
  return placed(measure, chars, path, size, frame) ?? placed(measure, chars, path, sizePx * SMALLEST_SHARE, frame);
}

export type LineLabelContext = Pick<
  CanvasRenderingContext2D,
  | "save" | "restore" | "translate" | "rotate" | "fillText" | "measureText" | "beginPath" | "moveTo" | "lineTo" | "stroke" | "setLineDash"
  | "font" | "fillStyle" | "strokeStyle" | "lineWidth" | "lineCap" | "globalAlpha" | "textAlign" | "textBaseline"
>;

/** The dashes a hidden label stands on, in the colour hidden walls are traced in: the players do not get this. */
function dashBaseline(ctx: LineLabelContext, measure: MeasureLabel, { size, glyphs }: LineLayout, cellPx: number): void {
  const under = ({ x, y, angle }: LineGlyph, along: number): Point => [
    x + Math.cos(angle) * along - Math.sin(angle) * size * 0.65,
    y + Math.sin(angle) * along + Math.cos(angle) * size * 0.65,
  ];
  const first = glyphs[0];
  const last = glyphs[glyphs.length - 1];
  const points = [under(first, -measure(first.char, size) / 2), ...glyphs.map((g) => under(g, 0)), under(last, measure(last.char, size) / 2)];
  // The dash says "hidden", so it is drawn at full strength over a dark copy: faint like the letters, it was lost on cobbles.
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";
  ctx.setLineDash([cellPx * 0.12, cellPx * 0.1]);
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  const width = Math.max(1, cellPx * 0.04);
  for (const [lineWidth, colour] of [[width * 2.5, "rgba(0,0,0,0.6)"], [width, "rgba(255,240,180,0.95)"]] as const) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
}

/**
 * Letters every label the audience gets. `players` draws only the shown ones; `editor` draws all, a hidden one faint
 * over a dashed baseline. A name too long for its line is lettered anyway at the smallest size, past the line's ends.
 * A picture passes its own rectangle as `frame`: a name that cannot be set inside it is left out rather than cut off.
 */
export function paintLineLabels(
  ctx: LineLabelContext,
  labels: Record<string, LineLabel>,
  toPx: (point: Point) => Point,
  cellPx: number,
  audience: "editor" | "players",
  frame?: LineFrame,
): void {
  const measure = canvasMeasure(ctx);
  for (const label of Object.values(labels)) {
    const shown = isShownToPlayers(label);
    if (audience === "players" && !shown) continue;
    if (!label.text || label.path.length === 0) continue;
    const path = label.path.map(toPx);
    const sizePx = label.size * cellPx;
    const layout = layoutLineLabel(measure, label.text, path, sizePx, frame) ?? placed(measure, Array.from(label.text), path, sizePx * SMALLEST_SHARE, frame);
    if (!layout) continue;
    ctx.save();
    if (!shown) ctx.globalAlpha = HIDDEN_ALPHA;
    ctx.font = labelFont(layout.size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Every dark copy goes down before the first pale letter, so a neighbour's shadow never lies over one.
    for (const [offset, colour] of [[1, "rgba(0,0,0,0.55)"], [0, "rgba(255,240,180,0.95)"]] as const) {
      ctx.fillStyle = colour;
      for (const g of layout.glyphs) {
        ctx.save();
        ctx.translate(g.x + offset, g.y + offset);
        ctx.rotate(g.angle);
        ctx.fillText(g.char, 0, 0);
        ctx.restore();
      }
    }
    if (!shown) dashBaseline(ctx, measure, layout, cellPx);
    ctx.restore();
  }
}
