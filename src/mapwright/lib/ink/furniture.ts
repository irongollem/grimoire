/*
 * The sheet's furniture (#1456): the ruled border, the title cartouche, the scale bar and the compass, plus the
 * pin and tree stamps. The one facade over the stand-in art; nothing else draws any of these.
 */
import {
  COMPASS_RADIUS,
  compassRose,
  doubleRule,
  fillRect,
  lettering,
  pinStamp,
  scaleBar,
  textWidth,
  treeStamp,
} from "@/mapwright/lib/ink/furnitureStandins";
import { capHeight, type FontSet } from "@/mapwright/lib/ink/fonts";
import { PIGMENTS } from "@/mapwright/lib/ink/palette";
import type { Box, FontSpec, Furniture, Sheet, TextMeasurer, TitleBlock } from "@/mapwright/lib/ink/types";
import type { MapUnits } from "@/mapwright/public/ink";
import type { Seed } from "@/mapwright/public/types";

const PLATE_INSET = 28;
const PLATE_PAD = 20;
const PLATE_MIN = 310;
/** A longer title is set smaller rather than covering the town. */
const TITLE_MAX = 640;
/** Outer and inner rule of the sheet, units in from the edge. */
const BORDER = { inset: 9, gap: 4.5, strip: 20 };
const SCALE = { x: 34, up: 40, height: 7.5, longest: 430 };
const METRES_PER_FOOT = 0.3048;

const ROUND: Record<MapUnits, readonly number[]> = {
  feet: [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000],
  metres: [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000],
};

/** 1234567 as "1,234,567", the same on every machine. */
export function grouped(n: number): string {
  const digits = String(Math.round(n));
  let out = digits.slice(-3);
  for (let end = digits.length - 3; end > 0; end -= 3) out = `${digits.slice(Math.max(0, end - 3), end)},${out}`;
  return out;
}

/** The longest round distance whose bar still fits, and that bar's length in units at `k` units per metre. */
export function scaleFor(k: number, units: MapUnits): { value: number; length: number } {
  const unit = units === "feet" ? METRES_PER_FOOT : 1;
  const value = ROUND[units].reduce((best, v) => (v * unit * k <= SCALE.longest ? v : best));
  return { value, length: value * unit * k };
}

interface Run {
  text: string;
  font: FontSpec;
  x: number;
  baseline: number;
  rubric: boolean;
  scale: number;
}

interface Plan {
  seed: Seed;
  width: number;
  height: number;
  borderWidths: readonly [number, number];
  plateWidths: readonly [number, number];
  plate: Box;
  titles: Run[];
  scale: { length: number; y: number; runs: Run[]; backing: Box };
  compass: { x: number; y: number; north: Run };
  measure: TextMeasurer;
}

function titleRuns(title: TitleBlock, fonts: FontSet, measure: TextMeasurer): { runs: Run[]; plate: Box } {
  const printed = (text: string, font: FontSpec) => (font.caps ? text.toUpperCase() : text);
  const name = printed(title.name, fonts.title);
  const initial = fonts.initial ? name.slice(0, 1) : "";
  const rest = name.slice(initial.length);
  const initialWidth = fonts.initial ? textWidth(initial, fonts.initial, measure) + 1 : 0;
  const restWidth = textWidth(rest, fonts.title, measure);
  const fit = Math.min(1, TITLE_MAX / (initialWidth + restWidth));

  const band = title.band.slice(0, 1).toUpperCase() + title.band.slice(1);
  const souls = `${grouped(title.souls)} souls`;
  // Print sets the line as a heading; a written hand says it as a sentence.
  const sentence = fonts.subtitle.caps ? `${band}  ·  ${souls}` : `${band} of ${souls}`;
  const subtitle = printed(sentence, fonts.subtitle);

  const left = PLATE_INSET + PLATE_PAD;
  const top = PLATE_INSET;
  const run = (text: string, font: FontSpec, x: number, baseline: number, rubric: boolean, scale = 1): Run => ({
    text,
    font,
    x: x + (textWidth(text, font, measure) * scale) / 2,
    baseline,
    rubric,
    scale,
  });
  const runs: Run[] = [];
  if (fonts.initial) runs.push(run(initial, fonts.initial, left, top + 56, true, fit));
  if (rest) runs.push(run(rest, fonts.title, left + initialWidth * fit, top + 56, false, fit));
  runs.push(run(subtitle, fonts.subtitle, left, top + 82, true));
  if (title.dateLine) runs.push(run(title.dateLine, fonts.date, left, top + 104, false));

  const widest = Math.max(...runs.map((r) => r.x + (textWidth(r.text, r.font, measure) * r.scale) / 2 - left));
  const plate = {
    x0: PLATE_INSET,
    y0: top,
    x1: PLATE_INSET + Math.max(PLATE_MIN, widest + 2 * PLATE_PAD),
    y1: runs[runs.length - 1].baseline + 15,
  };
  return { runs, plate };
}

function scaleRuns(sheet: Sheet, units: MapUnits, fonts: FontSet, measure: TextMeasurer): Plan["scale"] & { box: Box } {
  const { value, length } = scaleFor(sheet.k, units);
  const y = sheet.height - SCALE.up;
  const baseline = y - 7;
  const runs = [
    { text: "0", at: 0 },
    { text: grouped(value / 2), at: 0.5 },
    { text: `${grouped(value)} ${units}`, at: 1 },
  ].map(({ text, at }) => ({ text, font: fonts.scale, x: SCALE.x + at * length, baseline, rubric: false, scale: 1 }));
  const last = runs[runs.length - 1];
  const box = {
    x0: SCALE.x - textWidth(runs[0].text, fonts.scale, measure) / 2 - 5,
    y0: baseline - fonts.scale.size - 3,
    x1: last.x + textWidth(last.text, fonts.scale, measure) / 2 + 6,
    y1: y + SCALE.height + 5,
  };
  return { length, y, runs, backing: box, box };
}

export const proceduralFurniture: Furniture = {
  layout(sheet, title, units, fonts, measure) {
    const { width, height } = sheet;
    const { runs, plate } = titleRuns(title, fonts, measure);
    const { box: scaleBox, ...scale } = scaleRuns(sheet, units, fonts, measure);
    const x = width - 70;
    const y = height - 76;
    const north: Run = { text: "N", font: fonts.north, x, baseline: y - COMPASS_RADIUS - 6 + capHeight(fonts.north) / 2 - 3, rubric: false, scale: 1 };

    const plan: Plan = {
      seed: sheet.seed,
      width,
      height,
      borderWidths: [sheet.weight(3), sheet.weight(0)],
      plateWidths: [sheet.weight(2), sheet.weight(0)],
      plate,
      titles: runs,
      scale,
      compass: { x, y, north },
      measure,
    };
    const { strip } = BORDER;
    const boxes: Box[] = [
      // Room for the rules running past the plate's corners.
      { x0: plate.x0 - 8, y0: plate.y0 - 8, x1: plate.x1 + 8, y1: plate.y1 + 8 },
      scaleBox,
      { x0: x - COMPASS_RADIUS - 2, y0: y - COMPASS_RADIUS - 9 - fonts.north.size, x1: x + COMPASS_RADIUS + 2, y1: y + COMPASS_RADIUS + 2 },
      { x0: 0, y0: 0, x1: width, y1: strip },
      { x0: 0, y0: height - strip, x1: width, y1: height },
      { x0: 0, y0: 0, x1: strip, y1: height },
      { x0: width - strip, y0: 0, x1: width, y1: height },
    ];
    return { boxes, plan };
  },

  draw(sink, opaque, hand) {
    const plan = opaque as Plan;
    const write = (run: Run) =>
      lettering(
        sink,
        "furniture",
        run.text,
        run.font,
        run.x,
        run.baseline,
        run.rubric ? PIGMENTS.rubric : hand.ink,
        run.rubric ? 1 : hand.inkAlpha,
        plan.measure,
        run.scale,
      );

    const { inset, gap } = BORDER;
    const sheetBox = { x0: inset, y0: inset, x1: plan.width - inset, y1: plan.height - inset };
    doubleRule(sink, sheetBox, gap, plan.borderWidths, hand, plan.seed, 0);

    fillRect(sink, "furniture", plan.plate, hand.paperRgb, 0.96);
    doubleRule(sink, plan.plate, 3.5, plan.plateWidths, hand, plan.seed, 100);
    plan.titles.forEach(write);

    fillRect(sink, "furniture", plan.scale.backing, hand.paperRgb, 0.72);
    scaleBar(sink, SCALE.x, plan.scale.y, plan.scale.length, SCALE.height, hand);
    plan.scale.runs.forEach(write);

    compassRose(sink, plan.compass.x, plan.compass.y, hand);
    write(plan.compass.north);
  },

  tree: treeStamp,

  pin: (sink, pin, x, y, fonts, measure) => pinStamp(sink, pin, x, y, fonts.pin, measure),
};
