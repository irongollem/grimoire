/*
 * The builders' compasses and scale bars (#1456). The dwarves' rose is a chiselled square with a bold north, the
 * elves' is a flower of leaves, the halflings' a wheel with a small flower at its top; their bars are stone blocks,
 * a vine with leaf ticks and a row of round pebbles. Same room as the rose and bar of the human sheet.
 */
import { COMPASS_RADIUS, accentOf, fillShape, strokeShape } from "@/mapwright/lib/ink/furnitureStandins";
import {
  TAU,
  chamfered,
  circlePoints,
  leaf,
  leafSide,
} from "@/mapwright/lib/ink/furnitureCultureShapes";
import type { HandSpec } from "@/mapwright/lib/ink/hands";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { direction } from "@/mapwright/lib/trig";
import type { Culture } from "@/mapwright/public/ink";

type Made = Exclude<Culture, "human">;

/** Round dots as one op, each x, y, radius. */
function discs(sink: OpSink, list: readonly number[], rgb: Rgb, alpha: number): void {
  if (list.length > 0) sink.push("furniture", { t: "discs", xyr: new Float32Array(list), rgb, alpha });
}

/** A wedge from the middle out to a tip at `angle`, as its two halves: the ink one and the light one. */
function wedge(x: number, y: number, angle: number, tip: number, base: number, spread: number): { dark: number[]; light: number[] } {
  const at = (a: number, r: number) => {
    const [cos, sin] = direction(a);
    return [x + cos * r, y + sin * r];
  };
  return { dark: [x, y, ...at(angle - spread, base), ...at(angle, tip)], light: [x, y, ...at(angle, tip), ...at(angle + spread, base)] };
}

/** A square rose with its corners cut: a bold cross of kites, four short ones between, notches at the corners. */
function dwarvenCompass(sink: OpSink, x: number, y: number, hand: HandSpec, rubric: Rgb): void {
  const accent = accentOf(hand, rubric);
  const half = (h: number) => ({ x0: x - h, y0: y - h, x1: x + h, y1: y + h });
  fillShape(sink, "furniture", shapeOf([chamfered(half(38), 11)], true), hand.paperRgb, 0.72);
  strokeShape(sink, "furniture", shapeOf([chamfered(half(38), 11)], true), hand.ink, hand.inkAlpha, 1.7);
  strokeShape(sink, "furniture", shapeOf([chamfered(half(33), 9)], true), hand.ink, hand.inkAlpha * 0.7, 0.7);
  for (const long of [false, true]) {
    const parts = [0, 1, 2, 3].map((i) =>
      wedge(x, y, long ? (i * TAU) / 4 : (i * TAU) / 4 + TAU / 8, long ? (i === 3 ? 35 : 33) : 22, long ? 9 : 7, long ? 0.56 : 0.6),
    );
    fillShape(sink, "furniture", shapeOf(parts.map((p) => p.dark), true), long ? hand.ink : accent, hand.inkAlpha);
    fillShape(sink, "furniture", shapeOf(parts.map((p) => p.light), true), hand.paperRgb, 1);
    strokeShape(sink, "furniture", shapeOf(parts.flatMap((p) => [p.dark, p.light]), true), hand.ink, hand.inkAlpha, 0.9);
  }
  // A cut block in each chamfer, and the north tip's heavy notch.
  const blocks = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => [x + sx * 27, y + sy * 27, 2.2]));
  fillShape(
    sink,
    "furniture",
    shapeOf(
      blocks.map(([cx, cy, r]) => [cx - r, cy - r, cx + r, cy - r, cx + r, cy + r, cx - r, cy + r]),
      true,
    ),
    hand.ink,
    hand.inkAlpha,
  );
  fillShape(sink, "furniture", shapeOf([[x - 6, y - 38, x + 6, y - 38, x + 6, y - 44, x - 6, y - 44]], true), hand.ink, hand.inkAlpha);
}

/** A flower of leaves: long ones to the four winds, short ones between, a thin ring and a small hub. */
function elvenCompass(sink: OpSink, x: number, y: number, hand: HandSpec, rubric: Rgb): void {
  const accent = accentOf(hand, rubric);
  sink.push("furniture", { t: "discs", xyr: new Float32Array([x, y, COMPASS_RADIUS]), rgb: hand.paperRgb, alpha: 0.72 });
  strokeShape(sink, "furniture", shapeOf([circlePoints(x, y, 41, 48)], true), hand.ink, hand.inkAlpha * 0.55, 0.7);
  for (const long of [false, true]) {
    const dark: number[][] = [];
    const light: number[][] = [];
    for (let i = long ? 0 : 1; i < 8; i += 2) {
      const [dx, dy] = direction((i * TAU) / 8);
      const length = long ? (i === 6 ? 39 : 36) : 23;
      const width = long ? 6.4 : 3.8;
      dark.push([x, y, ...leafSide(x, y, dx, dy, length, width, 1).slice(2)]);
      light.push([x, y, ...leafSide(x, y, dx, dy, length, width, -1).slice(2)]);
    }
    fillShape(sink, "furniture", shapeOf(dark, true), long ? hand.ink : accent, hand.inkAlpha);
    fillShape(sink, "furniture", shapeOf(light, true), hand.paperRgb, 1);
    strokeShape(sink, "furniture", shapeOf([...dark, ...light], true), hand.ink, hand.inkAlpha, 0.8);
  }
  discs(sink, [x, y, 3.4], hand.ink, hand.inkAlpha);
  discs(sink, [x, y, 1.8], hand.paperRgb, 1);
}

/** A wheel: a thick rim, eight spokes, a knob at each wind and a small flower where north is. */
function halflingCompass(sink: OpSink, x: number, y: number, hand: HandSpec, rubric: Rgb): void {
  const accent = accentOf(hand, rubric);
  discs(sink, [x, y, COMPASS_RADIUS], hand.paperRgb, 0.72);
  strokeShape(sink, "furniture", shapeOf([circlePoints(x, y, 40, 48)], true), hand.ink, hand.inkAlpha, 2.4);
  strokeShape(sink, "furniture", shapeOf([circlePoints(x, y, 34, 48)], true), hand.ink, hand.inkAlpha * 0.55, 0.6);
  const dots: number[] = [];
  for (let i = 0; i < 16; i++) {
    const [dx, dy] = direction((i * TAU) / 16 + TAU / 32);
    dots.push(x + dx * 37, y + dy * 37, 1.1);
  }
  discs(sink, dots, hand.ink, hand.inkAlpha);
  const spoke = (i: number) => {
    const [dx, dy] = direction((i * TAU) / 8);
    return [x + dx * 6, y + dy * 6, x + dx * 31, y + dy * 31];
  };
  strokeShape(sink, "furniture", shapeOf([1, 3, 5, 7].map(spoke), false), accent, hand.inkAlpha, 1.4);
  strokeShape(sink, "furniture", shapeOf([0, 2, 4, 6].map(spoke), false), hand.ink, hand.inkAlpha, 2.2);
  // Knobs at east, south and west; a flower, in the rubric, at north (the first spoke after a quarter turn back).
  discs(sink, [x + 31, y, 3.6, x, y + 31, 3.6, x - 31, y, 3.6], hand.ink, hand.inkAlpha);
  const petals: number[] = [];
  for (let i = 0; i < 5; i++) {
    const [dx, dy] = direction((i * TAU) / 5 - TAU / 4);
    petals.push(x + dx * 3.8, y - 31 + dy * 3.8, 2.9);
  }
  discs(sink, petals, rubric, 1);
  discs(sink, [x, y - 31, 2.1], hand.paperRgb, 1);
  discs(sink, [x, y, 6.6], hand.ink, hand.inkAlpha);
  discs(sink, [x, y, 4.8], hand.paperRgb, 1);
  discs(sink, [x, y, 1.9], hand.ink, hand.inkAlpha);
}

/** The compass rose of a culture, `COMPASS_RADIUS` round about (x, y). */
export function cultureCompass(sink: OpSink, culture: Made, x: number, y: number, hand: HandSpec, rubric: Rgb): void {
  if (culture === "dwarven") dwarvenCompass(sink, x, y, hand, rubric);
  else if (culture === "elven") elvenCompass(sink, x, y, hand, rubric);
  else halflingCompass(sink, x, y, hand, rubric);
}

/** Four blocks of cut stone on a plinth, the first and third dark. */
function stoneBar(sink: OpSink, x: number, y: number, length: number, height: number, hand: HandSpec): void {
  const quarter = length / 4;
  const blocks = [0, 1, 2, 3].map((i) =>
    chamfered({ x0: x + i * quarter, y0: y, x1: x + (i + 1) * quarter - (i < 3 ? 1.6 : 0), y1: y + height }, 1.7),
  );
  fillShape(sink, "furniture", shapeOf(blocks, true), hand.paperRgb, 1);
  fillShape(sink, "furniture", shapeOf([blocks[0], blocks[2]], true), hand.ink, hand.inkAlpha);
  strokeShape(sink, "furniture", shapeOf(blocks, true), hand.ink, hand.inkAlpha, 1);
  strokeShape(sink, "furniture", shapeOf([[x, y + height + 2.6, x + length, y + height + 2.6]], false), hand.ink, hand.inkAlpha, 1.1);
}

/** A thin vine with a leaf at each quarter, the whole and half marks in ink and the quarters in outline. */
function vineBar(sink: OpSink, x: number, y: number, length: number, height: number, hand: HandSpec): void {
  const mid = y + height * 0.62;
  const steps = Math.max(8, Math.round(length / 3));
  const periods = Math.max(2, Math.round(length / 14));
  const wave: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const [, sin] = direction((TAU * periods * i) / steps);
    wave.push(x + (length * i) / steps, mid + 1.5 * sin);
  }
  strokeShape(sink, "furniture", shapeOf([wave], false), hand.ink, hand.inkAlpha, 0.9);
  const main = [0, 0.5, 1].map((f) => leaf(x + length * f, mid, 0, -1, 8.5, 2.2));
  const lesser = [0.25, 0.75].map((f) => leaf(x + length * f, mid, 0, -1, 6, 1.7));
  const below = [0, 0.25, 0.5, 0.75, 1].map((f) => leaf(x + length * f, mid, 0, 1, 3.6, 1));
  fillShape(sink, "furniture", shapeOf(main, true), hand.ink, hand.inkAlpha);
  fillShape(sink, "furniture", shapeOf(lesser, true), hand.paperRgb, 1);
  strokeShape(sink, "furniture", shapeOf([...main, ...lesser, ...below], true), hand.ink, hand.inkAlpha, 0.8);
}

/** A row of round pebbles, those of the first and third quarter dark. */
function pebbleBar(sink: OpSink, x: number, y: number, length: number, height: number, hand: HandSpec): void {
  const quarter = length / 4;
  const count = Math.max(2, Math.round(quarter / (height - 0.2)));
  const r = Math.min(height / 2, quarter / count / 2);
  const dark: number[] = [];
  const light: number[] = [];
  for (let q = 0; q < 4; q++) {
    for (let k = 0; k < count; k++) (q % 2 === 0 ? dark : light).push(x + q * quarter + (k + 0.5) * (quarter / count), y + height / 2, r - 0.1);
  }
  discs(sink, [...dark, ...light], hand.ink, hand.inkAlpha);
  discs(sink, light.map((v, i) => (i % 3 === 2 ? v - 0.95 : v)), hand.paperRgb, 1);
  // A post at each end.
  strokeShape(sink, "furniture", shapeOf([[x - 1, y + height + 1.4, x + length + 1, y + height + 1.4]], false), hand.ink, hand.inkAlpha, 0.8);
}

export function cultureScaleBar(sink: OpSink, culture: Made, x: number, y: number, length: number, height: number, hand: HandSpec): void {
  if (culture === "dwarven") stoneBar(sink, x, y, length, height, hand);
  else if (culture === "elven") vineBar(sink, x, y, length, height, hand);
  else pebbleBar(sink, x, y, length, height, hand);
}
