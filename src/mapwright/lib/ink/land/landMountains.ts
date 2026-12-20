/*
 * The mountains and hills of a land (#1456, story 10, design 12 frames 07 and 10): little profile ranges set where
 * `grid.ridge` runs high, as the canvas's `drawLand` stood them. Every spot is keyed by absolute metres (see
 * `landStampKit.ts`), so zooming only adds smaller ones between. The three hands draw the same range three ways: the
 * surveyor's is ruled and clean, the quill's wavers, the monk's is drawn standing up, taller, with the highest
 * ground capped in snow. A culture changes the weight of the line, never where a mountain is.
 */
import { stage } from "@/mapwright/lib/hash";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { CANVAS_UNIT, canvasScale, fieldOf, spotsOf, type LevelRule } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, OpSink, Weight } from "@/mapwright/lib/ink/types";
import { clamp, lerp, smoothstep } from "@/mapwright/lib/town/params";

const SPOT = stage("ink.land.stamp.mountain");

/** The canvas's mountain cell is 25 of its units (10 km); each finer level halves it. */
const RULE: LevelRule = { cell: 25 * CANVAS_UNIT, levels: 6, minU: 7, fullU: 12, outU: 38, deadU: 70 };
/**
 * The canvas drew one mountain to a 25-unit cell and made it wide enough to overlap its neighbours. A range here is
 * packed closer: the finer levels each add a share of their cells (a range's own foothills and its lesser peaks), only
 * where the ridge is high, so the middle of a range is big peaks and its edge is small ones. Zooming adds a level,
 * and no stamp of a coarser level moves.
 */
const FINER_PEAKS = 0.82;
/** The share a finer level keeps on a region's view: a range with air between its peaks, so its ridge line can be followed. */
const FINER_PEAKS_REGION = 0.42;
const FINER_HILLS = 0.5;
/** A finer level's peaks stand only where the ridge is this much above the mountain line. */
const FINER_RIDGE = 0.05;
/** Ridge above which a spot is a mountain, and above which it is a hill. */
const MOUNTAIN = 0.27;
const HILL = 0.14;
/** Hills are thinner than mountains: this share of the spots that could hold one do. */
const HILL_SHARE = 0.7;
/** Units: a stamp smaller than this is not drawn, and one smaller than `SIMPLE` is only its outline. */
const LEAST = 2.2;
const SIMPLE = 4.5;
/** Units: a peak narrower than this is a shaded outline, with no ribbing: the lesser peaks of a packed range are many. */
const RIBBED = 12;
/**
 * Units: the smallest a peak is drawn, by how near the view is (`canvasScale`: 1 is the whole land). A region of
 * peaks no wider than a thumb is a wallpaper; from the frame's width down the lesser peaks of the finer levels are
 * left out, so a range is its big peaks and a ridge you can follow, and two ranges have ground between them.
 * Hills keep to `HILL_FLOOR` of it.
 */
const REGION_FLOOR = 30;
const HILL_FLOOR = 0.4;
export const peakFloor = (scale: number): number => lerp(LEAST, REGION_FLOOR, smoothstep(1.5, 6, scale));
/** The flank's shade, as a share of the wash. */
const FLANK = 0.3;
const HAT = 0.55;

export interface Stamp {
  /** Sheet units. */
  x: number;
  y: number;
  /** Half the width of the foot, units. */
  z: number;
  kind: "mountain" | "hill";
  h1: number;
  h2: number;
  ridge: number;
  warmth: number;
  /** Metres: what keys the stamp's strokes. */
  mx: number;
  my: number;
}

const placed = new WeakMap<LandDraw, Stamp[]>();

/** The stamps the view shows, in the order they are drawn: the far ones first, so a near one covers a far one. */
export function placeMountains(draw: LandDraw): Stamp[] {
  const held = placed.get(draw);
  if (held) return held;
  const { sheet } = draw;
  const field = fieldOf(draw);
  const out: Stamp[] = [];
  const scale = canvasScale(draw);
  const floor = peakFloor(scale);
  const peaks = lerp(FINER_PEAKS, FINER_PEAKS_REGION, smoothstep(1.5, 6, scale));
  for (const spot of spotsOf(draw, RULE, SPOT, 60 / sheet.k)) {
    if (!field.at(spot.x, spot.y) || field.height() <= 0) continue;
    const ridge = field.ridge();
    if (ridge <= HILL) continue;
    const finer = spot.level > 0;
    const mountain = ridge > MOUNTAIN + (finer ? FINER_RIDGE : 0);
    if (mountain && finer && spot.pick >= peaks) continue;
    if (!mountain) {
      if (ridge <= HILL) continue;
      if (spot.h1 >= (finer ? FINER_HILLS : HILL_SHARE)) continue;
    }
    const z = mountain ? spot.u * (0.7 + clamp((ridge - MOUNTAIN) * 2.6, 0, 0.8)) * spot.grow : spot.u * (0.3 + (ridge - HILL) * 1.1) * spot.grow;
    if (z < LEAST) continue;
    if (z < floor * (mountain ? 1 : HILL_FLOOR)) continue;
    // A stamp's foot must stand on land: not on the shore, not out over the water.
    if (!field.landAround(spot.x, spot.y, (0.8 * z) / sheet.k)) continue;
    const warmth = field.warmth();
    out.push({ x: sheet.x(spot.x), y: sheet.y(spot.y), z, kind: mountain ? "mountain" : "hill", h1: spot.h1, h2: spot.h2, ridge, warmth, mx: spot.x, my: spot.y });
  }
  out.sort((a, b) => a.y - b.y);
  placed.set(draw, out);
  return out;
}

/** What the lettering keeps clear of. */
export function mountainBoxes(draw: LandDraw): Box[] {
  return placeMountains(draw).map((s) => ({ x0: s.x - s.z, y0: s.y - 1.45 * s.z, x1: s.x + s.z, y1: s.y + 0.2 * s.z }));
}

function weightFor(draw: LandDraw, z: number): Weight {
  const base = z >= 16 ? 2 : z >= 7 ? 1 : 0;
  const bump = draw.options.culture === "dwarven" ? 1 : draw.options.culture === "elven" ? -1 : 0;
  return clamp(base + bump, 0, 3) as Weight;
}

/** The share of a mountain that lies under snow: a winter's, the high cold ground's, and more of both standing up. */
function snowLine(draw: LandDraw, s: Stamp): number {
  const winter = draw.mood.snow * 0.62;
  const high = s.warmth > 0.62 ? 0 : (s.ridge - 0.62) * 1.6 + (draw.hand.projection === "elevation" ? 0.16 : 0);
  const cap = Math.max(winter, high);
  return cap < 0.12 ? 0 : Math.min(cap, 0.7);
}

/** How steeply a hachure falls, as a share of the outline's own fall: less, so it comes out on the outline. */
const HATCH_FALL = 0.55;

/**
 * A stroke of shading on a peak's far flank: it starts by the spine and runs down to end on the outline, `f` of the way
 * from the peak to the foot. `share` is how much of the way back to the spine it starts. Null where there is no spine
 * behind that point of the outline.
 */
export function hachure(peak: readonly number[], rk: readonly number[], right: readonly number[], mid: readonly number[], base: readonly number[], f: number, share: number): number[] | null {
  const [from, to, t] = f < 0.45 ? [peak, rk, f / 0.45] : [rk, right, (f - 0.45) / 0.55];
  const x = lerp(from[0], to[0], t);
  const y = lerp(from[1], to[1], t);
  const fall = (HATCH_FALL * (right[1] - peak[1])) / (right[0] - peak[0]);
  for (const [a, b] of [[peak, mid], [mid, base]]) {
    const sx = b[0] - a[0];
    const sy = b[1] - a[1];
    // (x, y) - u * (1, fall) = a + v * (b - a).
    const cross = sy - fall * sx;
    if (cross === 0) continue;
    const v = (y - a[1] - fall * (x - a[0])) / cross;
    if (v < 0 || v > 1) continue;
    const u = x - (a[0] + v * sx);
    if (u <= 0) continue;
    return [x - u * share, y - u * share * fall, x, y];
  }
  return null;
}

function drawMountain(draw: LandDraw, sink: OpSink, s: Stamp): void {
  const { pen, brush, hand, quality } = draw;
  const { x, y, z, h1, h2 } = s;
  const up = hand.projection === "elevation";
  const tall = (up ? 1.2 : 0.95) + (up ? 0.45 : 0.4) * h2;
  const peak = [x + (h1 - 0.5) * z * 0.3, y - z * tall * (draw.options.culture === "elven" ? 1.12 : 1)];
  const foot = up ? 0.72 : 0.82;
  const left = [x - z * foot, y + z * 0.05];
  const right = [x + z * (foot + 0.04), y + z * 0.1];
  const lk = [lerp(left[0], peak[0], 0.55) - z * 0.05, lerp(left[1], peak[1], 0.55) + z * 0.06];
  const rk = [lerp(peak[0], right[0], 0.45) + z * 0.07, lerp(peak[1], right[1], 0.45) - z * 0.04];
  const base = [x + (h2 - 0.5) * z * 0.3, y + z * 0.12];
  const mid = [lerp(peak[0], base[0], 0.5) + z * 0.08, lerp(peak[1], base[1], 0.5)];
  const key = keyAt(s.mx, s.my, 41);
  const silhouette = [...left, ...lk, ...peak, ...rk, ...right];

  // Knock out what lies behind: the wash's colour in the base, the ink drawn so far in the ink.
  brush.wash(shapeOf([silhouette], true), { id: "mountain", pigment: draw.mood.snow > 0 ? "snow" : "paper", strength: 1, knockout: true, key });
  if (z >= SIMPLE) brush.wash(shapeOf([[...peak, ...rk, ...right, ...base, ...mid]], true), { id: "flank", pigment: "earth", strength: FLANK, key: key + 1 });
  const cap = snowLine(draw, s);
  const capEdge: number[] = [];
  if (cap > 0) {
    const a = [lerp(peak[0], lk[0], cap * 1.6), lerp(peak[1], lk[1], cap * 1.6)];
    const b = [lerp(peak[0], rk[0], cap * 1.6), lerp(peak[1], rk[1], cap * 1.6)];
    const drop = z * 0.1;
    capEdge.push(...a, lerp(a[0], b[0], 0.28), lerp(a[1], b[1], 0.28) + drop, lerp(a[0], b[0], 0.52), lerp(a[1], b[1], 0.52) - drop * 0.4, lerp(a[0], b[0], 0.76), lerp(a[1], b[1], 0.76) + drop * 0.9, ...b);
    brush.wash(shapeOf([[...peak, ...capEdge]], true), { id: "snowcap", pigment: "snow", strength: 0.9, key: key + 2 });
  }
  sink.push("ink", { t: "fill", shape: shapeOf([silhouette], true), rgb: hand.paperRgb, alpha: 1, erase: true });

  const w = weightFor(draw, z);
  pen.line(silhouette, false, { id: "mountain", weight: w, key });
  if (z >= SIMPLE) {
    pen.line([...peak, ...mid, ...base], false, { id: "mountain:ridge", weight: 0, alpha: HAT, key: key + 3 });
    if (capEdge.length) pen.line(capEdge, false, { id: "mountain:cap", weight: 0, alpha: 0.8, key: key + 4 });
    if (quality !== "draft" && z >= RIBBED) {
      const scale = draw.options.culture === "dwarven" ? 1.35 : draw.options.culture === "elven" ? 0.7 : 1;
      const count = Math.max(3, Math.round((z / 3.6) * scale * (up ? 1.3 : 1)));
      for (let n = 1; n <= count; n++) {
        const f = n / (count + 1);
        // Snow lies bare.
        if (cap > 0 && f < cap * 0.72 + 0.04) continue;
        const share = 0.78 + 0.22 * ((keyAt(s.mx, s.my, 50 + n) >>> 8) / 16777216);
        const stroke = hachure(peak, rk, right, mid, base, f, share);
        if (stroke) pen.line(stroke, false, { id: "mountain:hatch", weight: 0, alpha: HAT, key: keyAt(s.mx, s.my, 60 + n) });
      }
      if (up) {
        // Standing up, the near face is ribbed as well, with a few contour strokes across it.
        for (let n = 1; n <= 2; n++) {
          const f = 0.35 + 0.3 * n;
          const ax = lerp(left[0], lk[0], f);
          const ay = lerp(left[1], lk[1], f);
          pen.line([ax, ay, ax + z * (0.28 - 0.08 * n), ay + z * 0.04], false, { id: "mountain:contour", weight: 0, alpha: HAT * 0.8, key: keyAt(s.mx, s.my, 70 + n) });
        }
      }
    }
  }
  pen.flush(sink, "ink");
}

function drawHill(draw: LandDraw, sink: OpSink, s: Stamp): void {
  const { pen, brush, quality } = draw;
  const { x, y, z } = s;
  const key = keyAt(s.mx, s.my, 42);
  const arc: number[] = [];
  const control = [x - z * 0.2, y - z * 1.15];
  const ends = [x - z, y, x + z, y + z * 0.05];
  for (let n = 0; n <= 8; n++) {
    const t = n / 8;
    const a = (1 - t) * (1 - t);
    const b = 2 * t * (1 - t);
    const c = t * t;
    arc.push(a * ends[0] + b * control[0] + c * ends[2], a * ends[1] + b * control[1] + c * ends[3]);
  }
  brush.wash(shapeOf([arc], true), { id: "hill", pigment: "paper", strength: 0.34, knockout: true, key });
  pen.line(arc, false, { id: "hill", weight: z >= 9 ? 1 : 0, key });
  if (quality !== "draft" && z >= SIMPLE) {
    // Each starts on the outline and falls into the hill.
    for (let n = 0; n < 3; n++) {
      const at = 2 * (5 + n);
      const hx = arc[at];
      const hy = arc[at + 1];
      pen.line([hx, hy, hx - z * 0.1, hy + z * 0.3], false, { id: "hill:hatch", weight: 0, alpha: HAT, key: key + 1 + n });
    }
  }
  pen.flush(sink, "ink");
}

/** One mountain or hill, knocked out of what is behind it: the stamps are laid far to near. */
export function drawStamp(draw: LandDraw, sink: OpSink, s: Stamp): void {
  if (s.kind === "mountain") drawMountain(draw, sink, s);
  else drawHill(draw, sink, s);
}
