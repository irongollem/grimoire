/*
 * The marks of a burned or flooded land (#1456 M3b): the ash and charcoal where it burned, the standing water, its
 * ragged waterline and ripples where it flooded. In the pen's own marks, so ink alone (which lays no wash) still
 * says both. What burned and how deep it stands is `landHarm.ts`; trees, fields and places draw themselves.
 */
import { ringsOf } from "@/mapwright/lib/ink/harmGrid";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { visibleRuns } from "@/mapwright/lib/ink/land/landLines";
import { CANVAS_UNIT, fieldOf, spotsOf, type LevelRule } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandHarm } from "@/mapwright/lib/ink/land/landHarm";
import type { LandDraw } from "@/mapwright/lib/ink/land/landTypes";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { mix } from "@/mapwright/lib/ink/palette";
import type { OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { rand01, stage } from "@/mapwright/lib/hash";
import { direction } from "@/mapwright/lib/trig";
import { inLake } from "@/mapwright/lib/land/lakes";
import { BIOMES } from "@/mapwright/public/land";
import { valueNoise2 } from "@/mapwright/lib/town/valueNoise";
import type { Point } from "@/mapwright/public/types";

const FIXED = 0x01a9d;
const SOOT = stage("ink.land.harm.soot");
const RIPPLE = stage("ink.land.harm.ripple");
const FRAY = stage("ink.land.harm.fray");
const DROWNED = stage("ink.land.harm.drowned");
const MOTTLE = stage("ink.land.harm.mottle");
const SAND = BIOMES.indexOf("sand");
/** Eleven points round a unit circle, as x then y. */
const BLOT = Array.from({ length: 11 }, (_, i) => direction((i / 11) * 2 * Math.PI)).flat();

/** The burnt black of a sheet: the hand's ink, deeper. */
export const charOf = (draw: LandDraw): Rgb => mix(draw.hand.ink, [20, 16, 14], 0.6);

/** The inner edge of the ash, in the fire field's units past the fire's own edge. */
const DEEP = 0.09;

/** The shapes of the fire or the water, as sheet paths, those the view touches. */
function shapes(draw: LandDraw, level: number): { ring: Point[]; path: ArrayLike<number> }[] {
  const { sheet, hand, harm } = draw;
  if (!harm) return [];
  const step = Math.max(350, draw.view.width / 320);
  return ringsOf(harm.sampled, level).flatMap((line) => {
    if (!line.some(([x, y]) => sheet.visible(x, y, 20_000))) return [];
    const ring = frayed(line, step);
    return [{ ring, path: sheet.ring(ring, hand.wobble) }];
  });
}

/**
 * The outline with the ground's own unevenness on it: a lattice of 2 km draws straight runs up close. The stray is a
 * function of the place alone, so every view and every part of the drawing bends a line the same way.
 */
function frayed(ring: readonly Point[], step: number): Point[] {
  const out: Point[] = [];
  const push = (x: number, y: number) => {
    const dx = valueNoise2(FIXED, FRAY, x / 4_200, y / 4_200) - 0.5 + 0.35 * (valueNoise2(FIXED, FRAY, x / 1_100 + 57, y / 1_100) - 0.5);
    const dy = valueNoise2(FIXED, FRAY, x / 4_200 + 131, y / 4_200) - 0.5 + 0.35 * (valueNoise2(FIXED, FRAY, x / 1_100, y / 1_100 + 57) - 0.5);
    out.push([x + dx * 1_900, y + dy * 1_900]);
  };
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const parts = Math.max(1, Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / step));
    for (let n = 0; n < parts; n++) push(ax + ((bx - ax) * n) / parts, ay + ((by - ay) * n) / parts);
  }
  if (out.length) out.push(out[0]);
  return out;
}

const SOOT_RULE: LevelRule = { cell: 5 * CANVAS_UNIT, levels: 5, minU: 4.5, fullU: 6.5, outU: 20, deadU: 34 };
/** Ink alone has no wash to say "grey", so its charcoal lies thicker. */
const SOOT_RULE_INK: LevelRule = { ...SOOT_RULE, cell: 3.4 * CANVAS_UNIT, minU: 3, fullU: 4.5, outU: 13, deadU: 22 };

const MOTTLE_RULE: LevelRule = { cell: 17 * CANVAS_UNIT, levels: 4, minU: 16, fullU: 24, outU: 70, deadU: 110 };

/** The blotches of a burn: pale drifts of ash and black patches, each its own ragged shape, so no stretch lies even. */
function mottle(draw: LandDraw, sink: OpSink, harm: LandHarm): void {
  const { sheet, mood } = draw;
  const land = fieldOf(draw);
  const pale: number[][] = [];
  const dark: number[][] = [];
  for (const spot of spotsOf(draw, MOTTLE_RULE, MOTTLE, 0)) {
    if (!harm.burned(spot.x, spot.y) || !land.landAround(spot.x, spot.y, 2_500) || inLake(draw.model.lakes, spot.x, spot.y)) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    const reach = spot.u * (0.22 + 0.34 * spot.h1) * spot.grow;
    const blot: number[] = [];
    for (let n = 0; n < BLOT.length; n += 2) {
      const out = reach * (0.45 + 0.9 * rand01(FIXED, MOTTLE, Math.round(spot.x / 64), Math.round(spot.y / 64), n));
      blot.push(x + BLOT[n] * out * 1.35, y + BLOT[n + 1] * out * 0.8);
    }
    (spot.h2 < 0.45 ? pale : dark).push(blot);
  }
  if (pale.length) sink.push("wash", { t: "fill", shape: shapeOf(pale, true), rgb: mood.pigment("stone"), alpha: 0.42 });
  if (dark.length) sink.push("wash", { t: "fill", shape: shapeOf(dark, true), rgb: mood.pigment("shadow"), alpha: 0.12 });
}

/** The grey of burned ground on the wash, and its charcoal stipple and dry scratches on the ink. Laid under everything that stands. */
export function ashGround(draw: LandDraw, sink: OpSink): void {
  const { harm, paint, mood, pen, sheet } = draw;
  if (harm?.cause !== "fire") return;
  const old = harm.decline === "abandoned";
  if (paint.fills === "colour") {
    const rgb = mood.pigment("shadow");
    for (const [level, tone, alpha] of [
      // The green goes out of the ground first, then it greys, darkest where the fire stood longest.
      [0, mood.pigment("russet"), old ? 0.08 : 0.2],
      [0, rgb, old ? 0.06 : 0.12],
      [DEEP, rgb, old ? 0.05 : 0.1],
    ] as const) {
      const paths = shapes(draw, level).map((s) => s.path);
      if (paths.length) sink.push("wash", { t: "fill", shape: shapeOf(paths, true), rgb: tone, alpha });
    }
    if (!old) mottle(draw, sink, harm);
  }
  const char = charOf(draw);
  const knockout = paint.fills === "knockout";
  const land = fieldOf(draw);
  const dots: number[] = [];
  for (const spot of spotsOf(draw, knockout ? SOOT_RULE_INK : SOOT_RULE, SOOT, 0)) {
    // Gone by, a burn has half its black left.
    if (old && spot.pick < 0.55) continue;
    if (!harm.burned(spot.x, spot.y) || !land.at(spot.x, spot.y) || land.height() <= 0 || inLake(draw.model.lakes, spot.x, spot.y)) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    dots.push(x, y, (0.5 + 0.7 * spot.h1) * spot.grow);
    if (spot.h2 < 0.55) {
      dots.push(x + 2.4 * spot.grow, y + 1.1 * spot.h1, 0.55 * spot.grow);
    } else if (spot.h2 > 0.72) {
      // A dead stalk or a fallen limb.
      const lean = (spot.h1 - 0.5) * 5;
      pen.line([x, y, x + lean, y - 3.4 * spot.grow], false, { id: "ash:stalk", weight: 0, rgb: char, alpha: 0.7, key: keyAt(spot.x, spot.y, 61) });
    }
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: char, alpha: old ? 0.4 : 0.6 });
  // The edge of the burn, broken, where ink has only its own marks to bound it.
  for (const { ring } of shapes(draw, 0)) {
    for (const run of visibleRuns(ring, sheet)) {
      pen.line(sheet.ring(run, draw.hand.wobble), false, {
        id: "ash:edge",
        weight: 0,
        rgb: char,
        alpha: knockout ? 0.75 : 0.4,
        dash: "dots",
        key: keyAt(run[0][0], run[0][1], 62),
      });
    }
  }
  pen.flush(sink, "ink");
}

/** How much of the linework under standing water is taken away, so roads and old shores ghost through it. */
const VEIL = 0.72;
/** How opaque the water lies on the wash, and the silt over it. */
const WATER_ALPHA = 0.92;
/** How far the flood's blue leans to the water's own ink, so it stands apart from the pale sea. */
const FLOOD_DEPTH = 0.3;
const SILT_ALPHA = 0.08;

const FIELD_RULE: LevelRule = { cell: 15 * CANVAS_UNIT, levels: 4, minU: 13, fullU: 18, outU: 52, deadU: 80 };

/** Farmland under shallow water: a few crooked furrows and a broken hedge showing through, each plot lying its own way. */
function drownedFields(draw: LandDraw, harm: LandHarm): void {
  const { pen, sheet, hand } = draw;
  const land = fieldOf(draw);
  for (const spot of spotsOf(draw, FIELD_RULE, DROWNED, 0)) {
    const depth = harm.depth(spot.x, spot.y);
    if (depth <= 0 || depth > 0.6 * harm.level || spot.h2 > 0.7) continue;
    if (!land.landAround(spot.x, spot.y, 2_000) || land.cover() !== 0 || land.biome() === SAND || inLake(draw.model.lakes, spot.x, spot.y)) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    const size = (4 + 2.5 * spot.h1) * spot.grow;
    const [c, s] = direction((spot.h2 / 0.7 - 0.5) * 2.2);
    const at = (u: number, v: number): [number, number] => [x + (u * c - v * s) * size, y + (u * s + v * c) * size * 0.7];
    for (let row = -1; row <= 1; row++) {
      const short = 0.25 * rand01(FIXED, DROWNED, Math.round(spot.x / 64), Math.round(spot.y / 64), row + 1);
      pen.line([...at(-1 + short, row * 0.55), ...at(0, row * 0.55 + 0.08), ...at(1 - short, row * 0.55)], false, { id: "flood:furrow", weight: 0, rgb: hand.ink, alpha: 0.5, key: keyAt(spot.x, spot.y, 90 + row) });
    }
    pen.line([...at(-1.25, -1), ...at(-1.3, 0), ...at(-1.2, 1)], false, { id: "flood:hedge", weight: 1, rgb: draw.mood.greenInk, alpha: 0.75, dash: "dots", key: keyAt(spot.x, spot.y, 93) });
  }
}

const RIPPLE_RULE: LevelRule = { cell: 6.5 * CANVAS_UNIT, levels: 5, minU: 6.5, fullU: 9, outU: 26, deadU: 44 };

/** A water line runs only over land: along the sea it would double the coast. */
function landRuns(draw: LandDraw, ring: readonly Point[]): Point[][] {
  const land = fieldOf(draw);
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (const point of ring) {
    if (land.at(point[0], point[1]) && land.height() > 0 && !inLake(draw.model.lakes, point[0], point[1])) run.push(point);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** The flood: water on the wash, the lines under it dimmed, a ragged waterline, ripples, and reeds where it has stayed. */
export function floodWater(draw: LandDraw, sink: OpSink): void {
  const { harm, paint, mood, pen, sheet, hand } = draw;
  if (harm?.cause !== "flood") return;
  const all = shapes(draw, 0);
  if (!all.length) return;
  const paths = all.map((s) => s.path);
  const { water, season } = mood.mood;
  if (paint.fills === "colour") {
    sink.push("wash", { t: "fill", shape: shapeOf(paths, true), rgb: mix(mood.pigment("water"), mood.waterInk, water === "water" ? FLOOD_DEPTH : 0), alpha: WATER_ALPHA });
    if (water === "water") sink.push("wash", { t: "fill", shape: shapeOf(paths, true), rgb: mood.pigment("earth"), alpha: SILT_ALPHA });
  }
  sink.push("ink", { t: "fill", shape: shapeOf(paths, true), rgb: hand.paperRgb, alpha: VEIL, erase: true });
  // With no wash under them, the water's own lines must carry it alone.
  const bare = paint.fills === "knockout";
  const lines = [
    { rings: all.map((s) => s.ring), id: "flood:edge", weight: 2 as const, alpha: 0.9 },
    // A second line a way in, as the sea's soundings are drawn.
    { rings: shapes(draw, 0.55 * harm.level).map((s) => s.ring), id: "flood:inner", weight: 0 as const, alpha: bare ? 0.8 : 0.55 },
  ];
  for (const { rings, id, weight, alpha } of lines) {
    for (const ring of rings) {
      for (const land of landRuns(draw, ring)) {
        for (const run of visibleRuns(land, sheet)) {
          pen.line(sheet.ring(run, hand.wobble * 1.4), false, { id, weight, rgb: mood.bankInk ?? mood.waterInk, alpha, breaks: true, key: keyAt(run[0][0], run[0][1], 63) });
        }
      }
    }
  }
  drownedFields(draw, harm);
  const land = fieldOf(draw);
  const ice = water === "ice";
  const stayed = harm.decline === "abandoned";
  for (const spot of spotsOf(draw, RIPPLE_RULE, RIPPLE, 0)) {
    if (season === "winter" && spot.pick < 0.5) continue;
    const depth = harm.depth(spot.x, spot.y);
    if ( depth <= 0 || !land.at(spot.x, spot.y) || land.height() <= 0 || inLake(draw.model.lakes, spot.x, spot.y)) continue;
    const x = sheet.x(spot.x);
    const y = sheet.y(spot.y);
    const key = keyAt(spot.x, spot.y, 64);
    if (stayed && depth < 0.4 * harm.level && spot.h2 < 0.6) {
      // Reeds in the shallows of a water that has stayed.
      for (let n = -1; n <= 1; n++) {
        pen.line([x + n * 1.6, y + 1, x + n * 2.7, y - (3.6 - (n * n)) * spot.grow], false, { id: "flood:reed", weight: 0, rgb: mood.greenInk, alpha: 0.85, key: key + n + 1 });
      }
      continue;
    }
    if (ice) continue;
    const half = (2.6 + 1.8 * spot.h1) * spot.grow;
    const rise = 0.9 * spot.grow;
    pen.line([x - half, y, x - half / 2, y - rise, x, y, x + half / 2, y + rise * 0.6, x + half, y - rise * 0.4], false, {
      id: "flood:ripple",
      weight: 0,
      rgb: mood.waterInk,
      alpha: bare ? 0.85 : 0.75,
      key,
    });
  }
  pen.flush(sink, "ink");
}

/** Two short water lines across the foot of a place standing in the flood, its glyph `z` units to a step. */
export function waterAt(draw: LandDraw, sink: OpSink, x: number, y: number, z: number, mx: number, my: number): void {
  const { pen, mood, hand } = draw;
  for (const [row, half] of [
    [0, 3.4],
    [1.4, 2.3],
  ] as const) {
    const wy = y + z * (0.8 + row * 0.8);
    const w = z * half;
    const pts = [x - w, wy, x - w / 2, wy - z * 0.35, x, wy, x + w / 2, wy - z * 0.35, x + w, wy];
    sink.push("ink", { t: "stroke", shape: shapeOf([pts], false), rgb: hand.paperRgb, alpha: 0.85, width: 3, cap: "round", join: "round" });
    pen.line(pts, false, { id: "flood:foot", weight: 1, rgb: mood.waterInk, alpha: 0.9, key: keyAt(mx, my, 66 + row) });
  }
  pen.flush(sink, "ink");
}

/** Soot and fallen timber round the foot of a burned place. */
export function sootAt(draw: LandDraw, sink: OpSink, x: number, y: number, z: number, mx: number, my: number): void {
  const { pen } = draw;
  const char = charOf(draw);
  const dots: number[] = [];
  const rx = Math.round(mx / 64);
  const ry = Math.round(my / 64);
  for (let n = 0; n < 9; n++) {
    const a = rand01(FIXED, SOOT, rx, ry, 3 * n) * 2 - 1;
    const b = rand01(FIXED, SOOT, rx, ry, 3 * n + 1);
    dots.push(x + a * z * 3.4, y + z * (1.3 + (b - 0.6) * 1.2), z * (0.22 + 0.3 * rand01(FIXED, SOOT, rx, ry, 3 * n + 2)));
  }
  sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: char, alpha: 0.85 });
  for (const side of [-1, 1]) {
    pen.line([x + side * z * 3.3, y + z * 1.3, x + side * z * 0.8, y - z * 0.2], false, { id: "soot:timber", weight: 1, rgb: char, alpha: 0.9, key: keyAt(mx, my, 68 + side) });
  }
  pen.flush(sink, "ink");
}

/** A wisp of smoke off a place still smouldering: it leans up and to the right, thinning as it goes. */
export function smokeAt(draw: LandDraw, sink: OpSink, x: number, y: number, z: number, mx: number, my: number): void {
  const { pen } = draw;
  const rx = Math.round(mx / 64);
  const ry = Math.round(my / 64);
  for (let wisp = 0; wisp < 2; wisp++) {
    const tall = 14 + 8 * rand01(FIXED, SOOT, rx, ry, 40 + wisp);
    const fx = x + (wisp === 0 ? -z * 0.5 : z * 1.2);
    const fy = y - z * (1.2 - wisp * 0.5);
    const scale = wisp === 0 ? 1 : 0.7;
    const pts: number[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      // A lazy S: two bows, wider as it climbs.
      const bow = (t < 0.5 ? t * (0.5 - t) : -(t - 0.5) * (1 - t)) * 22 * (0.4 + t);
      pts.push(fx + (t * t * 7 + bow) * scale, fy - tall * t * scale);
    }
    // Paper under the line, so it reads over ash and stakes.
    sink.push("ink", { t: "stroke", shape: shapeOf([pts], false), rgb: draw.hand.paperRgb, alpha: 0.8, width: wisp === 0 ? 4.4 : 3.2, cap: "round", join: "round" });
    pen.line(pts, false, { id: "smoke", weight: wisp === 0 ? 2 : 1, rgb: draw.hand.ink, alpha: 0.7, key: keyAt(mx, my, 70 + wisp) });
  }
  pen.flush(sink, "ink");
}
