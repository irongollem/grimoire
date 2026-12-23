/*
 * What the history of a land's borders leaves on the sheet at a year (#1456, round M3c): the hatch over ground that
 * is disputed or has lately changed hands, and the border forts. The hatch is pen strokes and no fill: each follows
 * the lie of the land, lies in a strip along the line that was fought over, and stays where it is as
 * the view narrows. The zoning switched off shows neither.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { boxGrid, grown } from "@/mapwright/lib/ink/collide";
import { falls } from "@/mapwright/lib/ink/decline";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { HOLDS } from "@/mapwright/lib/ink/land/landHarm";
import { waterAt } from "@/mapwright/lib/ink/land/landHarmDraw";
import { dryDraw } from "@/mapwright/lib/ink/land/landLakes";
import { fortScale, ruinGlyph, type FortSpot } from "@/mapwright/lib/ink/land/landSettlements";
import { fieldOf, spotsOf, viewBounds, type Field, type LevelRule, type Spot } from "@/mapwright/lib/ink/land/landStampKit";
import { tower, type Plot } from "@/mapwright/lib/ink/land/landSymbols";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box as Letters, OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { nodeOf, nodeX, nodeY } from "@/mapwright/lib/land/nodes";
import { smoothstep } from "@/mapwright/lib/town/params";
import type { LandFort, LandHistory, LandStrip } from "@/mapwright/public/land";

const HATCH_STAGE = stage("ink.land.hatch");
/** About one stroke to seven sheet units at every zoom: a finer level grows in as the coarser thins out. */
const HATCH: LevelRule = { cell: 4096, levels: 4, minU: 3.5, fullU: 5.5, outU: 40, deadU: 64 };
/** A level this little grown draws nothing worth a stroke. */
const LEAST_GROWN = 0.2;
/** Metres: how far past the view a stroke is still walked. */
const HATCH_MARGIN = 6_000;
/** A stroke's length: this share of its level's cell, which counts for no more than `LONG_MOST` units. */
const LENGTH = 1.7;
const LONG_MOST = 14;
/**
 * Metres from the fought line at which the strokes begin to thin and at which they are gone: what is hatched is a strip
 * along that line, never the whole march behind it.
 */
const NEAR = 12_000;
const FAR = 26_000;
/** Ground this steep has its mountains drawn on it, and is left to them. */
const RIDGE_MOST = 0.5;
/** Metres either side that the heights are read for the way the ground lies. */
const SLOPE_REACH = 6_000;
/** The lean of a stroke on flat ground, where there is no contour to follow, and the slopes between which one takes over. */
const LEAN_X = 0.83;
const LEAN_Y = -0.55;
const FLAT = 0.004;
const SLOPED = 0.02;
/** The Monk lays two strokes in three, and heavier. */
const MONK_KEEPS = 0.67;

export interface HatchStroke {
  /** Metres: the stroke's middle. */
  x: number;
  y: number;
  /** The history's cell it lies in. */
  cell: number;
  /** Sheet units: x, y of three points. */
  points: number[];
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const boxes = new WeakMap<LandHistory, Map<number, Box>>();

/** The metres each cell spans, found once. */
function cellBoxes(draw: LandDraw, history: LandHistory): Map<number, Box> {
  let held = boxes.get(history);
  if (held) return held;
  held = new Map();
  const { grid } = draw.model;
  for (let i = 0; i < history.cell.length; i++) {
    const cell = history.cell[i];
    if (cell < 0) continue;
    const x = nodeX(grid, i);
    const y = nodeY(grid, i);
    const box = held.get(cell);
    if (!box) held.set(cell, { x0: x, y0: y, x1: x, y1: y });
    else {
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
    }
  }
  boxes.set(history, held);
  return held;
}

/** The strips hatched at the year. */
function stripsAt(history: LandHistory, growth: number): LandStrip[] {
  return history.strips.filter((s) => s.from <= growth && (s.until === undefined || growth < s.until));
}

/** The level spots of the part of the view that `box` covers: the same places the whole view would give. */
function spotsIn(draw: LandDraw, box: Box): Spot[] {
  const view = viewBounds(draw, HATCH_MARGIN);
  const x0 = Math.max(view.x0, box.x0);
  const x1 = Math.min(view.x1, box.x1);
  const y0 = Math.max(view.y0, box.y0);
  const y1 = Math.min(view.y1, box.y1);
  if (x1 <= x0 || y1 <= y0) return [];
  const { sheet } = draw;
  const window = { ...sheet, view: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, width: x1 - x0 }, height: (y1 - y0) * sheet.k };
  return spotsOf({ ...draw, sheet: window }, HATCH, HATCH_STAGE, 0);
}

/** The unit way a stroke runs at a point: along the contour where the ground slopes, and at the lean where it is flat. */
function lie(field: Field, x: number, y: number, height: number): [number, number] {
  const at = (px: number, py: number): number => (field.at(px, py) ? field.height() : height);
  const gx = (at(x + SLOPE_REACH, y) - at(x - SLOPE_REACH, y)) / (2 * SLOPE_REACH);
  const gy = (at(x, y + SLOPE_REACH) - at(x, y - SLOPE_REACH)) / (2 * SLOPE_REACH);
  const slope = Math.sqrt(gx * gx + gy * gy);
  if (slope <= FLAT) return [LEAN_X, LEAN_Y];
  const t = smoothstep(FLAT, SLOPED, slope);
  // Either way along a contour is the contour: take the one nearer the lean, so the blend never cancels out.
  const side = -gy * LEAN_X + gx * LEAN_Y < 0 ? -1 : 1;
  const dx = LEAN_X * (1 - t) + ((side * -gy) / slope) * t;
  const dy = LEAN_Y * (1 - t) + ((side * gx) / slope) * t;
  const length = Math.sqrt(dx * dx + dy * dy) || 1;
  return [dx / length, dy / length];
}

/** Every stroke of the hatch at the year and view; none without a history or with the zoning off. */
export function hatchStrokes(draw: LandDraw): HatchStroke[] {
  const { history } = draw.model;
  if (!history || draw.options.zoning === "off") return [];
  const { sheet, hand } = draw;
  const { grid } = draw.model;
  const ruled = hand.pen === "ruled";
  const monk = hand.id === "monk";
  const field = fieldOf(dryDraw(draw));
  const spans = cellBoxes(draw, history);
  const out: HatchStroke[] = [];
  for (const strip of stripsAt(history, draw.growth)) {
    const box = spans.get(strip.cell);
    if (!box) continue;
    for (const spot of spotsIn(draw, box)) {
      if (spot.grow < LEAST_GROWN || (monk && spot.h1 >= MONK_KEEPS)) continue;
      const { x, y } = spot;
      if (!field.at(x, y) || history.cell[nodeOf(grid, x, y)] !== strip.cell) continue;
      // The share of the four nodes round the spot that are the cell's: a soft edge, never the lattice's staircase.
      const fx = x / grid.step - grid.ix0;
      const fy = y / grid.step - grid.iy0;
      const c = Math.max(0, Math.min(grid.cols - 2, Math.floor(fx)));
      const r = Math.max(0, Math.min(grid.rows - 2, Math.floor(fy)));
      let share = 0;
      for (let n = 0; n < 4; n++) {
        if (history.cell[(r + (n >> 1)) * grid.cols + c + (n & 1)] !== strip.cell) continue;
        share += (n & 1 ? fx - c : 1 - (fx - c)) * (n >> 1 ? fy - r : 1 - (fy - r));
      }
      let nearest = Infinity;
      for (const node of strip.line) {
        const dx = nodeX(grid, node) - x;
        const dy = nodeY(grid, node) - y;
        nearest = Math.min(nearest, dx * dx + dy * dy);
      }
      const density = 1 - smoothstep(NEAR, FAR, Math.sqrt(nearest));
      if (spot.pick >= share * density) continue;
      if (!field.at(x, y) || field.height() <= 0 || field.ridge() > RIDGE_MOST) continue;
      if (field.cover() > 0 && spot.h2 < 0.5) continue;
      const height = field.height();
      let [dx, dy] = lie(field, x, y, height);
      const nudge = 0.14 * (spot.h2 - 0.5);
      [dx, dy] = [dx - dy * nudge, dy + dx * nudge];
      const norm = Math.sqrt(dx * dx + dy * dy);
      const half = (LENGTH * Math.min(spot.u, LONG_MOST) * spot.grow) / 2 / norm;
      const bow = ruled ? 0 : 0.12 * half * (rand01(sheet.seed, HATCH_STAGE, Math.round(x), Math.round(y)) - 0.5);
      const sx = sheet.x(x);
      const sy = sheet.y(y);
      out.push({
        x,
        y,
        cell: strip.cell,
        points: [sx - dx * half, sy - dy * half, sx - (dy / norm) * bow, sy + (dx / norm) * bow, sx + dx * half, sy + dy * half],
      });
    }
  }
  return out;
}

/** Units of clear paper kept between a stroke and a letter. */
const NAME_ROOM = 2.5;

/** The strokes that touch no letter of a name, along their whole length. */
function clearOf(strokes: HatchStroke[], names: readonly Letters[]): HatchStroke[] {
  if (names.length === 0) return strokes;
  const letters = boxGrid<true>();
  for (const box of names) letters.add(grown(box, NAME_ROOM), true);
  const lettered = (x: number, y: number) => letters.hits({ x0: x, y0: y, x1: x, y1: y }).length > 0;
  return strokes.filter(({ points: p }) => {
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      if (lettered(p[0] + (p[4] - p[0]) * t, p[1] + (p[5] - p[1]) * t)) return false;
    }
    return true;
  });
}

/** The hatch, in a brown-red ink, under the borders' own line and clear of the names' letters. */
export function hatchOps(draw: LandDraw, sink: OpSink, names: readonly Letters[] = []): void {
  const { pen, hand, mood } = draw;
  const monk = hand.id === "monk";
  const strokes = clearOf(hatchStrokes(draw), names);
  if (strokes.length === 0) return;
  // A thread of paper under each stroke: the rubric's red is lost on a wood's green without it.
  sink.push("ink", { t: "stroke", shape: shapeOf(strokes.map((s) => s.points), false), rgb: hand.paperRgb, alpha: 0.4, width: monk ? 3 : 2.4, cap: "round", join: "round" });
  // Two parts rubric to one of the pen's own ink: pen hatching along the land, not a red scratch over it.
  const half = (i: 0 | 1 | 2) => Math.round((2 * mood.tones.rubric[i] + hand.ink[i]) / 3);
  const rgb: Rgb = [half(0), half(1), half(2)];
  for (const stroke of strokes) {
    pen.line(stroke.points, false, {
      id: "hatch",
      weight: monk ? 2 : 1,
      rgb,
      alpha: monk ? 0.65 : 0.68,
      breaks: hand.pen !== "ruled",
      key: keyAt(stroke.x, stroke.y, 33),
    });
  }
  pen.flush(sink, "ink");
}

/** Whether a fort stands as a ruin: it was left to fall, or the land's decline took it. */
export function fortRuined(draw: LandDraw, fort: LandFort): boolean {
  return (fort.ruined !== undefined && draw.growth >= fort.ruined) || falls(draw.options.decline, fort.id, HOLDS.city);
}

/** A standing fort drawn up: a low crenellated tower on its own ground, a wall either side and a pennon. */
function standing(draw: LandDraw, sink: OpSink, f: LandFort, x: number, y: number, z: number): void {
  const { pen, brush, mood, hand } = draw;
  const plot: Plot = { draw, knock: [], mx: f.x, my: f.y };
  const pad = [x - z * 3.4, y + z, x - z * 2, y - z * 0.1, x + z * 2, y - z * 0.1, x + z * 3.4, y + z, x + z * 2, y + z * 1.7, x - z * 2, y + z * 1.7];
  plot.knock.push(pad);
  brush.wash(shapeOf([pad], true), { id: "place", pigment: "paper", strength: 1, knockout: true, key: keyAt(f.x, f.y, 20) });
  tower(plot, x, y + z, z * 2.6, z * 3.4, null);
  // Stone over the paper: a white tower is lost against a snowy mountain.
  brush.wash(shapeOf([[x - z * 1.3, y + z, x + z * 1.3, y + z, x + z * 1.3, y - z * 2.4, x - z * 1.3, y - z * 2.4]], true), { id: "fort", pigment: "stone", strength: 0.9, key: keyAt(f.x, f.y, 21) });
  brush.flush(sink);
  sink.push("ink", { t: "fill", shape: shapeOf(plot.knock, true), rgb: hand.paperRgb, alpha: 1, erase: true });
  for (const side of [-1, 1]) {
    const wall = [x + side * z * 1.3, y + z * 0.1, x + side * z * 3.1, y + z * 0.3, x + side * z * 3.1, y + z * 1.1];
    pen.line(wall, false, { id: "fort:wall", weight: 1, key: keyAt(f.x, f.y, 34 + side) });
  }
  const top = y + z - z * 3.4;
  const mast = top - z * 2.4;
  pen.line([x, top, x, mast], false, { id: "fort:mast", weight: 1, key: keyAt(f.x, f.y, 36) });
  sink.push("ink", { t: "fill", shape: shapeOf([[x, mast, x + z * 2.1, mast + z * 0.6, x, mast + z * 1.3]], true), rgb: mood.tones.rubric, alpha: 1 });
  pen.flush(sink, "ink");
  const { lit } = mood;
  if (lit.windows > 0) sink.push("ink", { t: "discs", xyr: Float32Array.of(x, y - z * 0.6, 0.55 * lit.size), rgb: lit.window, alpha: 0.95 });
}

/** The surveyor's mark: a diamond with a dot; a ruin's is dashed and has none. Ruled, so no pen: a stroke as the places' marks are. */
function diamond(draw: LandDraw, sink: OpSink, x: number, y: number, z: number, ruin: boolean): void {
  const { hand } = draw;
  const r = z * 2.6;
  const ring = shapeOf([[x, y - r, x + r, y, x, y + r, x - r, y]], true);
  sink.push("ink", { t: "fill", shape: ring, rgb: hand.paperRgb, alpha: 1 });
  sink.push("ink", { t: "stroke", shape: ring, rgb: hand.ink, alpha: hand.inkAlpha, width: 1.5, ...(ruin && { dash: [3, 2.4] }), cap: "butt", join: "miter" });
  if (!ruin) sink.push("ink", { t: "discs", xyr: Float32Array.of(x, y, r * 0.3), rgb: hand.ink, alpha: 1 });
}

/** The forts built by the year, over the places, where `placeForts` fitted them. */
export function fortOps(draw: LandDraw, sink: OpSink, spots: readonly FortSpot[]): void {
  const z = fortScale(draw);
  const surveyor = draw.hand.id === "surveyor";
  for (const { fort: f, x, y } of [...spots].sort((a, b) => a.y - b.y)) {
    const ruin = fortRuined(draw, f);
    if (surveyor) diamond(draw, sink, x, y, z, ruin);
    else if (ruin) ruinGlyph(draw, sink, f.x, f.y, x, y, 1.2 * z);
    else standing(draw, sink, f, x, y, z);
    if (draw.harm && draw.harm.depth(f.x, f.y) > 0) waterAt(draw, sink, x, y, z * 0.9, f.x, f.y);
  }
}
